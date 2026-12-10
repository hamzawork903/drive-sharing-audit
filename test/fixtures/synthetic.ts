/**
 * Synthetic fixtures. Every name, address and domain here is invented for
 * this repository: no real tenant, person or file is represented.
 *
 * Tenant domains use example.com / example.org, which are reserved for
 * documentation. Outside domains use example.net.
 */

import type {
  DirectorySnapshot,
  DriveFileRecord,
  DrivePermission,
  PermissionRole,
  PermissionType,
} from "../../src/core/types.js";
import type { SharedDriveRecord } from "../../src/core/classify.js";

export const TENANT = "example.com";
export const TENANT_ALIAS = "example.org";
export const OUTSIDE = "partner.example.net";

export const directory: DirectorySnapshot = {
  tenantDomains: new Set([TENANT, TENANT_ALIAS]),
  suspended: new Set([`dana.left@${TENANT}`]),
  deleted: new Set([`sam.gone@${TENANT}`]),
};

let nextId = 0;
function permissionId(): string {
  nextId += 1;
  return `perm-${String(nextId).padStart(4, "0")}`;
}

export function permission(
  type: PermissionType,
  role: PermissionRole,
  extra: Partial<DrivePermission> = {},
): DrivePermission {
  return { id: permissionId(), type, role, ...extra };
}

export function anyonePermission(
  role: PermissionRole = "reader",
  allowFileDiscovery = false,
): DrivePermission {
  return permission("anyone", role, { allowFileDiscovery });
}

export function userPermission(
  emailAddress: string,
  role: PermissionRole = "reader",
  extra: Partial<DrivePermission> = {},
): DrivePermission {
  return permission("user", role, { emailAddress, ...extra });
}

export function domainPermission(
  domain: string,
  role: PermissionRole = "reader",
  allowFileDiscovery = false,
): DrivePermission {
  return permission("domain", role, { domain, allowFileDiscovery });
}

export function inherited(base: DrivePermission, from = "drive-abc"): DrivePermission {
  return {
    ...base,
    permissionDetails: [
      { inherited: true, inheritedFrom: from, role: base.role, permissionType: "member" },
    ],
  };
}

export function file(
  overrides: Partial<DriveFileRecord> & { permissions?: readonly DrivePermission[] } = {},
): DriveFileRecord {
  return {
    id: "file-0001",
    name: "Synthetic planning notes",
    mimeType: "application/vnd.google-apps.document",
    webViewLink: "https://drive.example.com/file/d/file-0001/view",
    modifiedTime: "2026-11-01T09:00:00.000Z",
    ownerEmails: [`alex.carter@${TENANT}`],
    permissions: [],
    permissionsComplete: true,
    ...overrides,
  };
}

export function sharedDriveFile(
  overrides: Partial<DriveFileRecord> & { permissions?: readonly DrivePermission[] } = {},
): DriveFileRecord {
  return file({
    id: "file-sd-0001",
    ownerEmails: [],
    driveId: "drive-abc",
    hasAugmentedPermissions: true,
    ...overrides,
  });
}

export function sharedDrive(overrides: Partial<SharedDriveRecord> = {}): SharedDriveRecord {
  return {
    id: "drive-abc",
    name: "Synthetic Marketing",
    permissions: [],
    permissionsComplete: true,
    ...overrides,
  };
}

/** A fixed clock, so expiry tests do not depend on when they are run. */
export const NOW = new Date("2026-12-09T12:00:00.000Z");
