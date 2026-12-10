import type {
  DirectoryUser,
  DriveApi,
  FilePage,
  SharedDriveSummary,
} from "../../src/google/drive.js";
import { ApiError } from "../../src/google/http.js";
import type { DriveFileRecord, DrivePermission } from "../../src/core/types.js";

export interface FakeTenant {
  readonly domains: readonly string[];
  readonly users: readonly DirectoryUser[];
  /** Files owned by each user, keyed by address. Paged in twos. */
  readonly ownedFiles: Readonly<Record<string, readonly DriveFileRecord[]>>;
  readonly drives?: readonly SharedDriveSummary[];
  readonly driveMembers?: Readonly<Record<string, readonly DrivePermission[]>>;
  readonly driveFiles?: Readonly<Record<string, readonly DriveFileRecord[]>>;
  /** Permissions returned by the per-file fallback call. */
  readonly filePermissions?: Readonly<Record<string, readonly DrivePermission[]>>;
  /** Addresses whose listing throws, to exercise the failure path. */
  readonly failingUsers?: readonly string[];
  /** Drives whose file listing is refused, as for a drive with no member. */
  readonly unreachableDrives?: readonly string[];
  readonly incompleteFor?: readonly string[];
}

/** An in-memory Drive. Pages in twos so pagination and resume are exercised. */
export class FakeDriveApi implements DriveApi {
  readonly calls: string[] = [];
  readonly #tenant: FakeTenant;

  constructor(tenant: FakeTenant) {
    this.#tenant = tenant;
  }

  async *listUsers(): AsyncGenerator<readonly DirectoryUser[]> {
    this.calls.push("listUsers");
    yield this.#tenant.users;
  }

  listDomains(): Promise<readonly string[]> {
    this.calls.push("listDomains");
    return Promise.resolve(this.#tenant.domains);
  }

  async *#page(
    key: string,
    files: readonly DriveFileRecord[],
    startToken?: string,
  ): AsyncGenerator<FilePage> {
    const size = 2;
    let index = startToken ? Number(startToken) : 0;
    for (;;) {
      const slice = files.slice(index, index + size);
      const next = index + size < files.length ? String(index + size) : undefined;
      yield {
        files: slice,
        pageToken: index === 0 ? undefined : String(index),
        nextPageToken: next,
        incompleteSearch: this.#tenant.incompleteFor?.includes(key) ?? false,
      };
      if (!next) return;
      index += size;
    }
  }

  async *listOwnedFiles(subject: string, startToken?: string): AsyncGenerator<FilePage> {
    this.calls.push(`listOwnedFiles:${subject}`);
    if (this.#tenant.failingUsers?.includes(subject)) {
      throw new ApiError(403, "forbidden", `cannot impersonate ${subject}`);
    }
    yield* this.#page(subject, this.#tenant.ownedFiles[subject] ?? [], startToken);
  }

  async *listSharedDrives(): AsyncGenerator<readonly SharedDriveSummary[]> {
    this.calls.push("listSharedDrives");
    yield this.#tenant.drives ?? [];
  }

  listDrivePermissions(driveId: string): Promise<readonly DrivePermission[]> {
    this.calls.push(`listDrivePermissions:${driveId}`);
    return Promise.resolve(this.#tenant.driveMembers?.[driveId] ?? []);
  }

  async *listDriveFiles(
    driveId: string,
    subject: string,
    startToken?: string,
  ): AsyncGenerator<FilePage> {
    this.calls.push(`listDriveFiles:${driveId}:${subject}`);
    if (this.#tenant.unreachableDrives?.includes(driveId)) {
      throw new ApiError(404, "notFound", `no access to ${driveId}`);
    }
    yield* this.#page(driveId, this.#tenant.driveFiles?.[driveId] ?? [], startToken);
  }

  listFilePermissions(fileId: string): Promise<readonly DrivePermission[]> {
    this.calls.push(`listFilePermissions:${fileId}`);
    const permissions = this.#tenant.filePermissions?.[fileId];
    if (!permissions) throw new ApiError(403, "insufficientFilePermissions", "denied");
    return Promise.resolve(permissions);
  }
}
