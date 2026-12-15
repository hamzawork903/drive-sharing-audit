/**
 * Normalised shapes for the parts of the Google Drive API this tool reads.
 *
 * These mirror Drive API v3 field names so that the fetch layer can map
 * one-to-one, but they are deliberately *our* types: the classifier must not
 * depend on the Google client library, so that it can be tested without
 * credentials or a network.
 */

export type PermissionType = "user" | "group" | "domain" | "anyone";

export type PermissionRole =
  | "owner"
  | "organizer"
  | "fileOrganizer"
  | "writer"
  | "commenter"
  | "reader";

/** Roles that let the grantee change the file. */
const WRITE_ROLES: ReadonlySet<PermissionRole> = new Set<PermissionRole>([
  "owner",
  "organizer",
  "fileOrganizer",
  "writer",
]);

export function isWriteRole(role: PermissionRole): boolean {
  return WRITE_ROLES.has(role);
}

export interface PermissionDetail {
  /** True when the grant comes from a parent folder or the shared drive. */
  readonly inherited: boolean;
  readonly inheritedFrom?: string;
  readonly role: PermissionRole;
  readonly permissionType: "file" | "member";
}

export interface DrivePermission {
  readonly id: string;
  readonly type: PermissionType;
  readonly role: PermissionRole;
  /** Present for `user` and `group` grants. */
  readonly emailAddress?: string;
  /** Present for `domain` grants. */
  readonly domain?: string;
  /**
   * Only meaningful for `domain` and `anyone`. True means the item appears in
   * search results for that audience; false means link-only.
   * Must be named explicitly in the API `fields` mask or it is never returned.
   */
  readonly allowFileDiscovery?: boolean;
  /** True when the grantee's Google account has been deleted. */
  readonly deleted?: boolean;
  /** RFC 3339. Only settable on `user` and `group` grants. */
  readonly expirationTime?: string;
  /** Set to "published" for permissions returned for the published-to-web view. */
  readonly view?: string;
  readonly permissionDetails?: readonly PermissionDetail[];
}

export interface DriveFileRecord {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly webViewLink?: string;
  readonly modifiedTime?: string;
  /** Empty for items in shared drives, which have no owner. */
  readonly ownerEmails: readonly string[];
  /** Present only for items in shared drives. */
  readonly driveId?: string;
  readonly trashed?: boolean;
  /**
   * Only populated for items in shared drives. True when the item carries
   * permissions of its own rather than only inheriting from the drive.
   */
  readonly hasAugmentedPermissions?: boolean;
  readonly permissions: readonly DrivePermission[];
  /**
   * False when permissions could not be read in full for this file. A false
   * value means "we do not know", never "nothing found".
   */
  readonly permissionsComplete: boolean;
}

/**
 * Who counts as internal, and who has left. Built once per scan from the
 * Admin Directory API.
 */
export interface DirectorySnapshot {
  /** Primary, secondary and alias domains of the tenant, lowercased. */
  readonly tenantDomains: ReadonlySet<string>;
  /** Lowercased addresses of suspended users. */
  readonly suspended: ReadonlySet<string>;
  /** Lowercased addresses of deleted users still visible in the directory. */
  readonly deleted: ReadonlySet<string>;
  /**
   * Addresses that count as inside, whatever their domain.
   *
   * A personal Google account's domain is gmail.com, and treating that as
   * "the organisation" would make every file shared with any other Gmail user
   * look internal — a silent miss, which is the worst answer this tool can
   * give. For a consumer account the inside is one person, named here.
   */
  readonly insiders?: ReadonlySet<string>;
}

export type Severity = "critical" | "high" | "medium" | "low";

export type FindingCategory =
  /** `anyone` can find this in search as well as open it. */
  | "public-discoverable"
  /** `anyone` with the link can open it. */
  | "public-link"
  /** Published to the web through the Docs editors. */
  | "published-web"
  /** Granted to a whole outside domain. */
  | "external-domain"
  /** Granted to a named person or group outside the tenant. */
  | "external-user"
  /** Granted to a consumer email account (gmail.com and similar). */
  | "personal-account"
  /** Grantee has left: suspended, deleted, or a deleted Google account. */
  | "departed-access"
  /** The file is owned by someone who has left. */
  | "owned-by-departed";

export interface Finding {
  readonly fileId: string;
  readonly category: FindingCategory;
  readonly severity: Severity;
  readonly permissionId?: string;
  /** Email address or domain of the grantee, where there is one. */
  readonly grantee?: string;
  readonly role?: PermissionRole;
  /** True when the grantee can change the file, not only read it. */
  readonly writable: boolean;
  /** Short, machine-stable reason. Not for display without context. */
  readonly reason: string;
}

const SEVERITY_ORDER: readonly Severity[] = ["low", "medium", "high", "critical"];

/** Raise a severity by one band, stopping at `critical`. */
export function escalate(severity: Severity): Severity {
  const i = SEVERITY_ORDER.indexOf(severity);
  return SEVERITY_ORDER[Math.min(i + 1, SEVERITY_ORDER.length - 1)] ?? severity;
}

export function compareSeverity(a: Severity, b: Severity): number {
  return SEVERITY_ORDER.indexOf(b) - SEVERITY_ORDER.indexOf(a);
}
