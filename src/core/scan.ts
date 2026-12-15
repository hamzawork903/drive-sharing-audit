/**
 * Scan orchestration.
 *
 * Three passes, in order: the directory (who is internal, who has left),
 * every user's own files, then shared drives. Everything is written as it is
 * found, and page cursors are saved after every page, so an interrupted scan
 * resumes from the page it was on rather than from the beginning.
 *
 * The scanner's job is to be honest about coverage. Anything it could not
 * read is recorded as a note, and the report leads with those notes, because
 * a clean report that quietly skipped half the tenant is worse than no report.
 */

import type { DriveApi, DirectoryUser } from "../google/drive.js";
import { ApiError } from "../google/http.js";
import { ExhaustedError } from "../google/throttle.js";
import type { ScanStore, FileRow } from "../store/db.js";
import { classifyFile, classifySharedDrive } from "./classify.js";
import { mapConcurrent } from "./concurrency.js";
import { emailDomain, isConsumerDomain } from "./domains.js";
import type { DirectorySnapshot, DriveFileRecord, Finding } from "./types.js";

export type ScanMode = "me" | "domain";

export interface ScanOptions {
  readonly mode: ScanMode;
  /** How many users to scan at once. The project quota pool is the real cap. */
  readonly concurrency?: number;
  /** In `me` mode, the single account being scanned. */
  readonly subject?: string;
  /**
   * In domain mode, the administrator to impersonate when listing files
   * inside shared drives. Preferred over an arbitrary user because an admin
   * is the account most likely to be a member of them.
   */
  readonly adminSubject?: string;
  /** Resume this scan instead of starting a new one. */
  readonly resumeScanId?: number;
  readonly now?: () => Date;
  readonly onProgress?: (event: ProgressEvent) => void;
}

export interface ProgressEvent {
  readonly phase: "directory" | "my-drive" | "shared-drives" | "done";
  readonly subject?: string;
  readonly files?: number;
  readonly findings?: number;
  readonly message?: string;
}

export interface ScanResult {
  readonly scanId: number;
  readonly files: number;
  readonly findings: number;
  readonly usersScanned: number;
  readonly usersSkipped: number;
  readonly drivesTotal: number;
  readonly drivesFileLevel: number;
}

function toFileRow(file: DriveFileRecord): FileRow {
  return {
    fileId: file.id,
    name: file.name,
    mimeType: file.mimeType,
    webViewLink: file.webViewLink ?? null,
    modifiedTime: file.modifiedTime ?? null,
    owner: file.ownerEmails[0] ?? null,
    driveId: file.driveId ?? null,
    permissionsComplete: file.permissionsComplete,
  };
}

/** A user whose Drive cannot be listed, with the reason the report will show. */
function skipReason(user: DirectoryUser): string | null {
  if (user.deleted) return "account deleted; its Drive no longer exists";
  if (user.suspended) return "account suspended; Google refuses impersonation";
  if (user.archived) return "account archived; Drive not listable";
  return null;
}

export class Scanner {
  readonly #api: DriveApi;
  readonly #store: ScanStore;
  readonly #now: () => Date;

  constructor(api: DriveApi, store: ScanStore, now: () => Date = () => new Date()) {
    this.#api = api;
    this.#store = store;
    this.#now = now;
  }

  async run(options: ScanOptions): Promise<ScanResult> {
    const progress = options.onProgress ?? (() => undefined);

    const resumeId = options.resumeScanId;
    const { scanId, directory } =
      resumeId === undefined ? await this.#begin(options, progress) : this.#resume(resumeId);

    const scanned = await this.#scanOwnedFiles(scanId, directory, options, progress);
    // Shared drives are a domain-mode capability. Drive's drives.list is not
    // covered by drive.metadata.readonly, which is the only scope me mode
    // holds, and widening that scope to reach them would cost every me-mode
    // user more access than the tool needs. Say so in the coverage instead of
    // failing, or worse, reporting zero shared drives as though there were none.
    const drives =
      options.mode === "me"
        ? { total: 0, fileLevel: 0 }
        : await this.#scanSharedDrives(scanId, directory, options, progress);
    if (options.mode === "me") {
      this.#store.addNote(
        scanId,
        "me-mode-no-shared-drives",
        "",
        "Shared drives are not covered in me mode; run domain mode as an administrator to include them",
      );
    }

    this.#store.finishScan(scanId, this.#now());
    progress({ phase: "done" });

    const users = this.#store.listUsers(scanId);
    return {
      scanId,
      files: this.#store.countFiles(scanId),
      findings: this.#store.listFindings(scanId).length,
      usersScanned: scanned,
      usersSkipped: users.filter((u) => u.state === "skipped" || u.state === "failed").length,
      drivesTotal: drives.total,
      drivesFileLevel: drives.fileLevel,
    };
  }

  #resume(scanId: number): { scanId: number; directory: DirectorySnapshot } {
    const departed = this.#store.departed(scanId);
    return {
      scanId,
      directory: {
        tenantDomains: new Set(this.#store.tenantDomains(scanId)),
        suspended: departed.suspended,
        deleted: departed.deleted,
      },
    };
  }

  async #begin(
    options: ScanOptions,
    progress: (event: ProgressEvent) => void,
  ): Promise<{ scanId: number; directory: DirectorySnapshot }> {
    progress({ phase: "directory" });

    if (options.mode === "me") {
      const subject = options.subject;
      if (!subject) throw new Error("me mode needs the signed-in account's address");
      const domain = emailDomain(subject);
      // gmail.com is not an organisation. Treating a consumer domain as the
      // tenant would silently mark every other Gmail user as a colleague.
      const domains = domain && !isConsumerDomain(domain) ? [domain] : [];
      const scanId = this.#store.startScan("me", domains, this.#now());
      this.#store.putUsers(scanId, [
        { email: subject.toLowerCase(), suspended: false, archived: false, deleted: false },
      ]);
      return {
        scanId,
        directory: {
          tenantDomains: new Set(domains),
          suspended: new Set(),
          deleted: new Set(),
          // Whatever the domain, the signed-in account is always inside.
          insiders: new Set([subject.toLowerCase()]),
        },
      };
    }

    const domains = await this.#api.listDomains();
    const scanId = this.#store.startScan("domain", domains, this.#now());

    for await (const batch of this.#api.listUsers()) {
      this.#store.transaction(() => {
        this.#store.putUsers(scanId, batch);
      });
      progress({ phase: "directory", message: `${String(batch.length)} users` });
    }

    for (const user of this.#store.listUsers(scanId)) {
      const reason = skipReason({
        email: user.email,
        suspended: user.suspended,
        archived: user.archived,
        deleted: user.deleted,
      });
      if (reason) {
        this.#store.setUserState(scanId, user.email, "skipped", reason);
        this.#store.addNote(scanId, "user-skipped", user.email, reason);
      }
    }

    const departed = this.#store.departed(scanId);
    return {
      scanId,
      directory: {
        tenantDomains: new Set(domains),
        suspended: departed.suspended,
        deleted: departed.deleted,
      },
    };
  }

  async #scanOwnedFiles(
    scanId: number,
    directory: DirectorySnapshot,
    options: ScanOptions,
    progress: (event: ProgressEvent) => void,
  ): Promise<number> {
    const pending = this.#store.listUsers(scanId, "pending");
    let scanned = 0;

    await mapConcurrent(pending, options.concurrency ?? 8, async (user) => {
      try {
        const resumeToken = this.#store.cursor(scanId, "my-drive", user.email);
        for await (const page of this.#api.listOwnedFiles(user.email, resumeToken)) {
          await this.#ingest(scanId, directory, page.files, user.email, options);
          if (page.incompleteSearch) {
            this.#store.addNote(scanId, "incomplete-search", user.email, "Drive reported a partial search");
          }
          this.#store.saveCursor(scanId, "my-drive", user.email, page.nextPageToken);
          progress({ phase: "my-drive", subject: user.email, files: page.files.length });
        }
        this.#store.setUserState(scanId, user.email, "done");
        scanned += 1;
      } catch (error) {
        const message = describe(error);
        this.#store.setUserState(scanId, user.email, "failed", message);
        this.#store.addNote(scanId, "user-failed", user.email, message);
        progress({ phase: "my-drive", subject: user.email, message });
      }
    });

    return scanned;
  }

  async #scanSharedDrives(
    scanId: number,
    directory: DirectorySnapshot,
    options: ScanOptions,
    progress: (event: ProgressEvent) => void,
  ): Promise<{ total: number; fileLevel: number }> {
    progress({ phase: "shared-drives" });
    const subject =
      options.subject ?? options.adminSubject ?? this.#store.listUsers(scanId, "done")[0]?.email;
    let total = 0;
    let fileLevel = 0;

    for await (const batch of this.#api.listSharedDrives()) {
      for (const drive of batch) {
        total += 1;
        this.#store.putDrive(scanId, {
          driveId: drive.id,
          name: drive.name,
          fileLevelScanned: false,
        });

        // Membership first: a domain administrator can always read this, even
        // for a drive they are not a member of, so it is the one part of
        // shared drive coverage that is never partial.
        try {
          const members = await this.#api.listDrivePermissions(drive.id);
          const findings = classifySharedDrive(
            { id: drive.id, name: drive.name, permissions: members, permissionsComplete: true },
            directory,
            { now: options.now?.() ?? this.#now() },
          );
          this.#store.transaction(() => {
            this.#store.putFindings(scanId, findings);
          });
        } catch (error) {
          this.#store.addNote(scanId, "drive-members-only", drive.id, describe(error));
        }

        if (!subject) continue;

        // Files inside the drive need an account that can actually see them.
        try {
          const resumeToken = this.#store.cursor(scanId, "drive-files", drive.id);
          for await (const page of this.#api.listDriveFiles(drive.id, subject, resumeToken)) {
            await this.#ingest(scanId, directory, page.files, subject, options);
            this.#store.saveCursor(scanId, "drive-files", drive.id, page.nextPageToken);
          }
          this.#store.putDrive(scanId, {
            driveId: drive.id,
            name: drive.name,
            fileLevelScanned: true,
          });
          fileLevel += 1;
        } catch (error) {
          this.#store.addNote(
            scanId,
            "drive-members-only",
            drive.id,
            `members listed, files not: ${describe(error)}`,
          );
        }
        progress({ phase: "shared-drives", subject: drive.name });
      }
    }

    return { total, fileLevel };
  }

  /**
   * Store a page of files and their findings. Files whose permissions were
   * not inlined get one extra call each; that is why the listing asks for
   * `hasAugmentedPermissions`, which keeps the extra calls to the minority of
   * shared drive files that carry permissions of their own.
   */
  async #ingest(
    scanId: number,
    directory: DirectorySnapshot,
    files: readonly DriveFileRecord[],
    subject: string,
    options: ScanOptions,
  ): Promise<void> {
    const now = options.now?.() ?? this.#now();
    const rows: FileRow[] = [];
    const findings: Finding[] = [];

    for (const file of files) {
      let record = file;
      if (!file.permissionsComplete) {
        try {
          const permissions = await this.#api.listFilePermissions(file.id, subject);
          record = { ...file, permissions, permissionsComplete: true };
        } catch (error) {
          this.#store.addNote(scanId, "permissions-degraded", file.id, describe(error));
        }
      }
      rows.push(toFileRow(record));
      findings.push(...classifyFile(record, directory, { now }));
    }

    this.#store.transaction(() => {
      this.#store.putFiles(scanId, rows);
      this.#store.putFindings(scanId, findings);
    });
  }
}

function describe(error: unknown): string {
  if (error instanceof ApiError) return `${error.reason} (${String(error.status)})`;
  if (error instanceof ExhaustedError) return `rate limited, gave up after ${String(error.attempts)} tries`;
  return error instanceof Error ? error.message : String(error);
}
