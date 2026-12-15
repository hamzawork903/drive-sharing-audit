/**
 * The scan store.
 *
 * A scan of a large tenant takes a long time and will be interrupted, so
 * everything is written as it is found and every page cursor is recorded.
 * `node:sqlite` is used rather than a driver from npm: it ships with Node, so
 * the tool installs with no native build step and no extra dependency.
 *
 * The file this writes contains file names, owners and email addresses. It is
 * company data. It never leaves the machine, and `.gitignore` excludes it.
 */

import { DatabaseSync } from "node:sqlite";

import type { Finding, PermissionRole, Severity } from "../core/types.js";

export interface ScanRow {
  readonly id: number;
  readonly mode: string;
  readonly startedAt: string;
  readonly finishedAt: string | null;
}

export type UserState = "pending" | "done" | "skipped" | "failed";

export interface UserRow {
  readonly email: string;
  readonly suspended: boolean;
  readonly archived: boolean;
  readonly deleted: boolean;
  readonly state: UserState;
  readonly note: string | null;
}

export interface FileRow {
  readonly fileId: string;
  readonly name: string;
  readonly mimeType: string;
  readonly webViewLink: string | null;
  readonly modifiedTime: string | null;
  readonly owner: string | null;
  readonly driveId: string | null;
  readonly permissionsComplete: boolean;
}

export interface DriveRow {
  readonly driveId: string;
  readonly name: string;
  /** Whether files inside this drive could be listed, not just its members. */
  readonly fileLevelScanned: boolean;
}

/** Anything that limits what the report can honestly claim to have seen. */
export type NoteKind =
  | "user-skipped"
  | "user-failed"
  | "incomplete-search"
  | "permissions-degraded"
  | "drive-members-only"
  | "me-mode-no-shared-drives";

const SCHEMA = `
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS scans (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  mode          TEXT NOT NULL,
  started_at    TEXT NOT NULL,
  finished_at   TEXT,
  tenant_domains TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS users (
  scan_id   INTEGER NOT NULL REFERENCES scans(id),
  email     TEXT NOT NULL,
  suspended INTEGER NOT NULL DEFAULT 0,
  archived  INTEGER NOT NULL DEFAULT 0,
  deleted   INTEGER NOT NULL DEFAULT 0,
  state     TEXT NOT NULL DEFAULT 'pending',
  note      TEXT,
  PRIMARY KEY (scan_id, email)
);

CREATE TABLE IF NOT EXISTS cursors (
  scan_id    INTEGER NOT NULL REFERENCES scans(id),
  kind       TEXT NOT NULL,
  subject    TEXT NOT NULL,
  page_token TEXT,
  PRIMARY KEY (scan_id, kind, subject)
);

CREATE TABLE IF NOT EXISTS files (
  scan_id              INTEGER NOT NULL REFERENCES scans(id),
  file_id              TEXT NOT NULL,
  name                 TEXT NOT NULL,
  mime_type            TEXT NOT NULL,
  web_view_link        TEXT,
  modified_time        TEXT,
  owner                TEXT,
  drive_id             TEXT,
  permissions_complete INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (scan_id, file_id)
);

CREATE TABLE IF NOT EXISTS drives (
  scan_id            INTEGER NOT NULL REFERENCES scans(id),
  drive_id           TEXT NOT NULL,
  name               TEXT NOT NULL,
  file_level_scanned INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scan_id, drive_id)
);

CREATE TABLE IF NOT EXISTS findings (
  scan_id       INTEGER NOT NULL REFERENCES scans(id),
  subject_id    TEXT NOT NULL,
  category      TEXT NOT NULL,
  severity      TEXT NOT NULL,
  permission_id TEXT,
  grantee       TEXT,
  role          TEXT,
  writable      INTEGER NOT NULL DEFAULT 0,
  reason        TEXT NOT NULL,
  PRIMARY KEY (scan_id, subject_id, category, permission_id, grantee)
);

CREATE TABLE IF NOT EXISTS notes (
  scan_id INTEGER NOT NULL REFERENCES scans(id),
  kind    TEXT NOT NULL,
  subject TEXT NOT NULL,
  detail  TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (scan_id, kind, subject)
);

CREATE INDEX IF NOT EXISTS findings_by_severity ON findings (scan_id, severity);
CREATE INDEX IF NOT EXISTS files_by_drive ON files (scan_id, drive_id);
`;

function bool(value: unknown): boolean {
  return value === 1 || value === true || value === "1";
}

/** Narrow a SQLite column to a string without stringifying an object. */
function text(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "bigint") return String(value);
  return "";
}

function textOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : text(value);
}

export class ScanStore {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec(SCHEMA);
  }

  close(): void {
    this.#db.close();
  }

  /** Run `work` in a transaction, rolling back if it throws. */
  transaction<T>(work: () => T): T {
    this.#db.exec("BEGIN");
    try {
      const result = work();
      this.#db.exec("COMMIT");
      return result;
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  startScan(mode: string, tenantDomains: readonly string[], startedAt = new Date()): number {
    this.#db
      .prepare("INSERT INTO scans (mode, started_at, tenant_domains) VALUES (?, ?, ?)")
      .run(mode, startedAt.toISOString(), tenantDomains.join(","));
    const row = this.#db.prepare("SELECT last_insert_rowid() AS id").get() as { id: number };
    return row.id;
  }

  finishScan(scanId: number, finishedAt = new Date()): void {
    this.#db
      .prepare("UPDATE scans SET finished_at = ? WHERE id = ?")
      .run(finishedAt.toISOString(), scanId);
  }

  /** How a scan was run, and whether it ever finished. */
  scanInfo(scanId: number): { mode: string; finished: boolean } | null {
    const row = this.#db
      .prepare("SELECT mode, finished_at FROM scans WHERE id = ?")
      .get(scanId) as { mode: string; finished_at: string | null } | undefined;
    if (!row) return null;
    return { mode: row.mode, finished: row.finished_at !== null };
  }

  /** True when this scan id exists. */
  scanExists(scanId: number): boolean {
    const row = this.#db.prepare("SELECT 1 AS present FROM scans WHERE id = ?").get(scanId) as
      | { present: number }
      | undefined;
    return row !== undefined;
  }

  /** The id of the most recent scan, finished or not. */
  latestScan(): number | null {
    const row = this.#db.prepare("SELECT id FROM scans ORDER BY id DESC LIMIT 1").get() as
      | { id: number }
      | undefined;
    return row?.id ?? null;
  }

  /** The most recent scan that never finished, if there is one. */
  latestUnfinishedScan(): ScanRow | null {
    const row = this.#db
      .prepare(
        "SELECT id, mode, started_at, finished_at FROM scans WHERE finished_at IS NULL ORDER BY id DESC LIMIT 1",
      )
      .get() as
      | { id: number; mode: string; started_at: string; finished_at: string | null }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      mode: row.mode,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
    };
  }

  tenantDomains(scanId: number): readonly string[] {
    const row = this.#db.prepare("SELECT tenant_domains AS d FROM scans WHERE id = ?").get(scanId) as
      | { d: string }
      | undefined;
    return row?.d ? row.d.split(",").filter(Boolean) : [];
  }

  putUsers(scanId: number, users: readonly Omit<UserRow, "state" | "note">[]): void {
    const statement = this.#db.prepare(
      `INSERT INTO users (scan_id, email, suspended, archived, deleted)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (scan_id, email) DO UPDATE SET
         suspended = excluded.suspended,
         archived  = excluded.archived,
         deleted   = max(users.deleted, excluded.deleted)`,
    );
    for (const user of users) {
      statement.run(
        scanId,
        user.email,
        user.suspended ? 1 : 0,
        user.archived ? 1 : 0,
        user.deleted ? 1 : 0,
      );
    }
  }

  setUserState(scanId: number, email: string, state: UserState, note?: string): void {
    this.#db
      .prepare("UPDATE users SET state = ?, note = ? WHERE scan_id = ? AND email = ?")
      .run(state, note ?? null, scanId, email);
  }

  listUsers(scanId: number, state?: UserState): readonly UserRow[] {
    const rows = (
      state
        ? this.#db
            .prepare(
              "SELECT email, suspended, archived, deleted, state, note FROM users WHERE scan_id = ? AND state = ? ORDER BY email",
            )
            .all(scanId, state)
        : this.#db
            .prepare(
              "SELECT email, suspended, archived, deleted, state, note FROM users WHERE scan_id = ? ORDER BY email",
            )
            .all(scanId)
    ) as Record<string, unknown>[];

    return rows.map((row) => ({
      email: text(row["email"]),
      suspended: bool(row["suspended"]),
      archived: bool(row["archived"]),
      deleted: bool(row["deleted"]),
      state: text(row["state"]) as UserState,
      note: textOrNull(row["note"]),
    }));
  }

  /** Addresses of everyone who has left: suspended, archived or deleted. */
  departed(scanId: number): { suspended: Set<string>; deleted: Set<string> } {
    const rows = this.#db
      .prepare(
        "SELECT email, suspended, archived, deleted FROM users WHERE scan_id = ? AND (suspended = 1 OR archived = 1 OR deleted = 1)",
      )
      .all(scanId) as Record<string, unknown>[];
    const suspended = new Set<string>();
    const deleted = new Set<string>();
    for (const row of rows) {
      const email = text(row["email"]);
      if (bool(row["deleted"])) deleted.add(email);
      else suspended.add(email);
    }
    return { suspended, deleted };
  }

  saveCursor(scanId: number, kind: string, subject: string, pageToken: string | undefined): void {
    this.#db
      .prepare(
        `INSERT INTO cursors (scan_id, kind, subject, page_token) VALUES (?, ?, ?, ?)
         ON CONFLICT (scan_id, kind, subject) DO UPDATE SET page_token = excluded.page_token`,
      )
      .run(scanId, kind, subject, pageToken ?? null);
  }

  cursor(scanId: number, kind: string, subject: string): string | undefined {
    const row = this.#db
      .prepare("SELECT page_token FROM cursors WHERE scan_id = ? AND kind = ? AND subject = ?")
      .get(scanId, kind, subject) as { page_token: string | null } | undefined;
    return row?.page_token ?? undefined;
  }

  putFiles(scanId: number, files: readonly FileRow[]): void {
    const statement = this.#db.prepare(
      `INSERT INTO files (scan_id, file_id, name, mime_type, web_view_link, modified_time, owner, drive_id, permissions_complete)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (scan_id, file_id) DO UPDATE SET
         permissions_complete = excluded.permissions_complete`,
    );
    for (const file of files) {
      statement.run(
        scanId,
        file.fileId,
        file.name,
        file.mimeType,
        file.webViewLink,
        file.modifiedTime,
        file.owner,
        file.driveId,
        file.permissionsComplete ? 1 : 0,
      );
    }
  }

  countFiles(scanId: number): number {
    const row = this.#db
      .prepare("SELECT count(*) AS c FROM files WHERE scan_id = ?")
      .get(scanId) as { c: number };
    return row.c;
  }

  putDrive(scanId: number, drive: DriveRow): void {
    this.#db
      .prepare(
        `INSERT INTO drives (scan_id, drive_id, name, file_level_scanned) VALUES (?, ?, ?, ?)
         ON CONFLICT (scan_id, drive_id) DO UPDATE SET
           name = excluded.name,
           file_level_scanned = max(drives.file_level_scanned, excluded.file_level_scanned)`,
      )
      .run(scanId, drive.driveId, drive.name, drive.fileLevelScanned ? 1 : 0);
  }

  listDrives(scanId: number): readonly DriveRow[] {
    const rows = this.#db
      .prepare(
        "SELECT drive_id, name, file_level_scanned FROM drives WHERE scan_id = ? ORDER BY name",
      )
      .all(scanId) as Record<string, unknown>[];
    return rows.map((row) => ({
      driveId: text(row["drive_id"]),
      name: text(row["name"]),
      fileLevelScanned: bool(row["file_level_scanned"]),
    }));
  }

  putFindings(scanId: number, findings: readonly Finding[]): void {
    const statement = this.#db.prepare(
      `INSERT INTO findings (scan_id, subject_id, category, severity, permission_id, grantee, role, writable, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (scan_id, subject_id, category, permission_id, grantee) DO UPDATE SET
         severity = excluded.severity,
         role     = excluded.role,
         writable = excluded.writable,
         reason   = excluded.reason`,
    );
    for (const finding of findings) {
      statement.run(
        scanId,
        finding.fileId,
        finding.category,
        finding.severity,
        finding.permissionId ?? "",
        finding.grantee ?? "",
        finding.role ?? null,
        finding.writable ? 1 : 0,
        finding.reason,
      );
    }
  }

  listFindings(scanId: number): readonly Finding[] {
    const rows = this.#db
      .prepare(
        `SELECT subject_id, category, severity, permission_id, grantee, role, writable, reason
         FROM findings WHERE scan_id = ?
         ORDER BY CASE severity
           WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
           category, grantee`,
      )
      .all(scanId) as Record<string, unknown>[];

    return rows.map((row) => {
      const permissionId = text(row["permission_id"]);
      const grantee = text(row["grantee"]);
      const role = row["role"] === null ? undefined : (text(row["role"]) as PermissionRole);
      return {
        fileId: text(row["subject_id"]),
        category: text(row["category"]) as Finding["category"],
        severity: text(row["severity"]) as Severity,
        ...(permissionId ? { permissionId } : {}),
        ...(grantee ? { grantee } : {}),
        ...(role ? { role } : {}),
        writable: bool(row["writable"]),
        reason: text(row["reason"]),
      };
    });
  }

  addNote(scanId: number, kind: NoteKind, subject: string, detail = ""): void {
    this.#db
      .prepare(
        `INSERT INTO notes (scan_id, kind, subject, detail) VALUES (?, ?, ?, ?)
         ON CONFLICT (scan_id, kind, subject) DO UPDATE SET detail = excluded.detail`,
      )
      .run(scanId, kind, subject, detail);
  }

  listNotes(scanId: number): readonly { kind: NoteKind; subject: string; detail: string }[] {
    const rows = this.#db
      .prepare("SELECT kind, subject, detail FROM notes WHERE scan_id = ? ORDER BY kind, subject")
      .all(scanId) as Record<string, unknown>[];
    return rows.map((row) => ({
      kind: text(row["kind"]) as NoteKind,
      subject: text(row["subject"]),
      detail: text(row["detail"]),
    }));
  }

  /** Look up a file's display details, for rendering a finding. */
  file(scanId: number, fileId: string): FileRow | null {
    const row = this.#db
      .prepare(
        "SELECT file_id, name, mime_type, web_view_link, modified_time, owner, drive_id, permissions_complete FROM files WHERE scan_id = ? AND file_id = ?",
      )
      .get(scanId, fileId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      fileId: text(row["file_id"]),
      name: text(row["name"]),
      mimeType: text(row["mime_type"]),
      webViewLink: textOrNull(row["web_view_link"]),
      modifiedTime: textOrNull(row["modified_time"]),
      owner: textOrNull(row["owner"]),
      driveId: textOrNull(row["drive_id"]),
      permissionsComplete: bool(row["permissions_complete"]),
    };
  }
}
