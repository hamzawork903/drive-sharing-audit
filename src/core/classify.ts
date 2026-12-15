/**
 * The classifier: given one file, its permissions, and a snapshot of the
 * directory, decide what is exposed.
 *
 * This module is pure. It performs no I/O, reads no clock it is not given,
 * and knows nothing about the Google client library. Everything that can be
 * wrong about this tool's conclusions can be wrong here, so everything here
 * is unit tested against synthetic fixtures.
 */

import { emailDomain, isConsumerDomain, normaliseAddress } from "./domains.js";
import type {
  DirectorySnapshot,
  DriveFileRecord,
  DrivePermission,
  Finding,
  FindingCategory,
  Severity,
} from "./types.js";
import { compareSeverity, escalate, isWriteRole } from "./types.js";

export interface ClassifyOptions {
  /** Clock, for deciding whether a permission has already expired. */
  readonly now?: Date;
  /**
   * Skip permissions inherited from a parent folder or from the shared drive
   * itself. Inherited access is reported once against the drive rather than
   * once per file, which is both cheaper and more actionable: an inherited
   * permission cannot be removed on the child.
   */
  readonly skipInherited?: boolean;
}

/** A shared drive and the members granted access to the drive as a whole. */
export interface SharedDriveRecord {
  readonly id: string;
  readonly name: string;
  readonly permissions: readonly DrivePermission[];
  readonly permissionsComplete: boolean;
}

const BASE_SEVERITY: Record<FindingCategory, Severity> = {
  "public-discoverable": "critical",
  "public-link": "high",
  "published-web": "high",
  "external-domain": "medium",
  "external-user": "medium",
  "personal-account": "high",
  "departed-access": "high",
  "owned-by-departed": "medium",
};

function isExpired(permission: DrivePermission, now: Date): boolean {
  if (!permission.expirationTime) return false;
  const expires = Date.parse(permission.expirationTime);
  return Number.isFinite(expires) && expires <= now.getTime();
}

function isInherited(permission: DrivePermission): boolean {
  return permission.permissionDetails?.some((d) => d.inherited) ?? false;
}

function hasDeparted(address: string, directory: DirectorySnapshot): "suspended" | "deleted" | null {
  if (directory.deleted.has(address)) return "deleted";
  if (directory.suspended.has(address)) return "suspended";
  return null;
}

function isInternalDomain(domain: string, directory: DirectorySnapshot): boolean {
  return directory.tenantDomains.has(domain.toLowerCase());
}

/** Is this grantee one of us: our domain, or the one account we scan for? */
function isInsider(address: string | undefined, directory: DirectorySnapshot): boolean {
  if (!address) return false;
  const lower = address.toLowerCase();
  if (directory.insiders?.has(lower)) return true;
  const domain = emailDomain(lower);
  return domain !== null && isInternalDomain(domain, directory);
}

function makeFinding(
  subjectId: string,
  category: FindingCategory,
  permission: DrivePermission,
  reason: string,
  options: { readonly bump?: boolean; readonly severity?: Severity } = {},
): Finding {
  const writable = isWriteRole(permission.role);
  let severity = options.severity ?? BASE_SEVERITY[category];
  if (options.bump) severity = escalate(severity);
  if (writable) severity = escalate(severity);

  const grantee = permission.emailAddress ?? permission.domain;
  return {
    fileId: subjectId,
    category,
    severity,
    permissionId: permission.id,
    ...(grantee === undefined ? {} : { grantee }),
    role: permission.role,
    writable,
    reason,
  };
}

/**
 * Classify a single permission. Returns null when the grant is not a finding:
 * an internal colleague, an expired grant, or the owner of the file.
 */
function classifyPermission(
  subjectId: string,
  permission: DrivePermission,
  directory: DirectorySnapshot,
  now: Date,
): Finding | null {
  if (isExpired(permission, now)) return null;

  // A permission returned for the published view means the file is published
  // to the web through the Docs editors, which is a separate exposure from
  // ordinary sharing and is invisible in the normal permission list.
  if (permission.view === "published") {
    // A publish restricted to the domain is a real exposure but a contained
    // one, so it does not carry the same weight as one open to the internet.
    const outside = permission.type === "anyone";
    return makeFinding(
      subjectId,
      "published-web",
      permission,
      outside ? "published to the web, readable by anyone" : "published within the domain",
      outside ? {} : { severity: "medium" },
    );
  }

  switch (permission.type) {
    case "anyone": {
      const discoverable = permission.allowFileDiscovery === true;
      return makeFinding(
        subjectId,
        discoverable ? "public-discoverable" : "public-link",
        permission,
        discoverable
          ? "anyone on the internet can find this in search"
          : "anyone with the link can open this",
      );
    }

    case "domain": {
      const domain = permission.domain?.toLowerCase();
      if (!domain) return null;
      if (isInternalDomain(domain, directory)) return null;
      return makeFinding(
        subjectId,
        "external-domain",
        permission,
        `shared with everyone at ${domain}`,
        { bump: permission.allowFileDiscovery === true },
      );
    }

    case "user":
    case "group": {
      // `deleted` on a permission means the grantee's Google account is gone.
      // That is a departure signal independent of the directory snapshot, and
      // it is the only signal available for accounts already purged.
      if (permission.deleted === true) {
        return makeFinding(
          subjectId,
          "departed-access",
          permission,
          "granted to an account that no longer exists",
        );
      }

      const address = permission.emailAddress ? normaliseAddress(permission.emailAddress) : null;
      if (!address) return null;

      const departed = hasDeparted(address, directory);
      if (departed) {
        return makeFinding(
          subjectId,
          "departed-access",
          permission,
          `still shared with a ${departed} account`,
        );
      }

      const domain = emailDomain(address);
      if (!domain) return null;
      if (isInsider(address, directory)) return null;

      if (permission.role === "owner") {
        // An outside owner is unusual but not an access grant we can revoke;
        // report it as an external user so it is at least visible.
        return makeFinding(subjectId, "external-user", permission, "owned by an outside account");
      }

      if (isConsumerDomain(domain)) {
        return makeFinding(
          subjectId,
          "personal-account",
          permission,
          `shared with a personal ${domain} account`,
        );
      }

      return makeFinding(subjectId, "external-user", permission, `shared with ${domain}`);
    }

    default:
      return null;
  }
}

function sortFindings(findings: Finding[]): Finding[] {
  return findings.sort(
    (a, b) =>
      compareSeverity(a.severity, b.severity) ||
      a.category.localeCompare(b.category) ||
      (a.grantee ?? "").localeCompare(b.grantee ?? ""),
  );
}

/**
 * Findings for one file. Inherited permissions are skipped by default; call
 * `classifySharedDrive` for the drive-level grants they come from.
 */
export function classifyFile(
  file: DriveFileRecord,
  directory: DirectorySnapshot,
  options: ClassifyOptions = {},
): Finding[] {
  const now = options.now ?? new Date();
  const skipInherited = options.skipInherited ?? true;
  const findings: Finding[] = [];

  for (const permission of file.permissions) {
    if (skipInherited && isInherited(permission)) continue;
    // An internal owner's own grant falls out of classifyPermission as null,
    // so it needs no special case here.
    const finding = classifyPermission(file.id, permission, directory, now);
    if (finding) findings.push(finding);
  }

  for (const owner of file.ownerEmails) {
    const address = normaliseAddress(owner);
    const departed = hasDeparted(address, directory);
    if (!departed) continue;
    findings.push({
      fileId: file.id,
      category: "owned-by-departed",
      severity: BASE_SEVERITY["owned-by-departed"],
      grantee: address,
      writable: true,
      reason: `owned by a ${departed} account`,
    });
  }

  return sortFindings(findings);
}

/**
 * Findings for a shared drive's own membership. This is the part of shared
 * drive exposure a domain administrator can read without being a member, so
 * it is always complete, unlike the file-level pass.
 */
export function classifySharedDrive(
  drive: SharedDriveRecord,
  directory: DirectorySnapshot,
  options: ClassifyOptions = {},
): Finding[] {
  const now = options.now ?? new Date();
  const findings: Finding[] = [];
  for (const permission of drive.permissions) {
    const finding = classifyPermission(drive.id, permission, directory, now);
    if (finding) findings.push(finding);
  }
  return sortFindings(findings);
}

/**
 * True when we could not read this file's permissions in full. Such a file
 * must be reported as unknown coverage, never as clean.
 */
export function isCoverageDegraded(file: DriveFileRecord): boolean {
  return !file.permissionsComplete;
}
