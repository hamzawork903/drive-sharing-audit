/**
 * The Drive and Admin Directory calls this tool makes, and nothing else.
 *
 * Field masks are pinned in one place on purpose. Google returns only
 * `id, type, kind, role` for a permission unless the mask names more, so a
 * mask missing `allowFileDiscovery` would silently downgrade every public,
 * searchable file to "link only", and a mask missing `deleted` would hide
 * every grant held by a purged account. A wrong mask here does not fail: it
 * quietly under-reports, which is the worst failure this tool can have.
 */

import type { GoogleHttp } from "./http.js";
import { QUOTA_UNITS } from "./throttle.js";
import type { DrivePermission, DriveFileRecord } from "../core/types.js";

const DRIVE_V3 = "https://www.googleapis.com/drive/v3";
const DIRECTORY_V1 = "https://admin.googleapis.com/admin/directory/v1";

/** Permission fields. See the note at the top of this file before editing. */
const PERMISSION_FIELDS =
  "id,type,role,emailAddress,domain,allowFileDiscovery,deleted,expirationTime,view,permissionDetails(inherited,inheritedFrom,role,permissionType)";

const FILE_FIELDS = [
  "id",
  "name",
  "mimeType",
  "webViewLink",
  "modifiedTime",
  "owners(emailAddress)",
  "driveId",
  "trashed",
  "shared",
  "hasAugmentedPermissions",
  `permissions(${PERMISSION_FIELDS})`,
].join(",");

const FILE_LIST_FIELDS = `nextPageToken,incompleteSearch,files(${FILE_FIELDS})`;

export interface RawPermission {
  id?: string;
  type?: string;
  role?: string;
  emailAddress?: string;
  domain?: string;
  allowFileDiscovery?: boolean;
  deleted?: boolean;
  expirationTime?: string;
  view?: string;
  permissionDetails?: {
    inherited?: boolean;
    inheritedFrom?: string;
    role?: string;
    permissionType?: string;
  }[];
}

export interface RawFile {
  id?: string;
  name?: string;
  mimeType?: string;
  webViewLink?: string;
  modifiedTime?: string;
  owners?: { emailAddress?: string }[];
  driveId?: string;
  trashed?: boolean;
  shared?: boolean;
  hasAugmentedPermissions?: boolean;
  permissions?: RawPermission[];
}

export interface DirectoryUser {
  readonly email: string;
  readonly suspended: boolean;
  readonly archived: boolean;
  /** True when the directory reports the account as deleted. */
  readonly deleted: boolean;
}

export interface SharedDriveSummary {
  readonly id: string;
  readonly name: string;
}

export interface FilePage {
  readonly files: readonly DriveFileRecord[];
  readonly pageToken: string | undefined;
  readonly nextPageToken: string | undefined;
  readonly incompleteSearch: boolean;
}

export function toPermission(raw: RawPermission): DrivePermission | null {
  if (!raw.id || !raw.type || !raw.role) return null;
  return {
    id: raw.id,
    type: raw.type as DrivePermission["type"],
    role: raw.role as DrivePermission["role"],
    ...(raw.emailAddress === undefined ? {} : { emailAddress: raw.emailAddress }),
    ...(raw.domain === undefined ? {} : { domain: raw.domain }),
    ...(raw.allowFileDiscovery === undefined
      ? {}
      : { allowFileDiscovery: raw.allowFileDiscovery }),
    ...(raw.deleted === undefined ? {} : { deleted: raw.deleted }),
    ...(raw.expirationTime === undefined ? {} : { expirationTime: raw.expirationTime }),
    ...(raw.view === undefined ? {} : { view: raw.view }),
    ...(raw.permissionDetails === undefined
      ? {}
      : {
          permissionDetails: raw.permissionDetails.map((d) => ({
            inherited: d.inherited ?? false,
            ...(d.inheritedFrom === undefined ? {} : { inheritedFrom: d.inheritedFrom }),
            role: (d.role ?? raw.role) as DrivePermission["role"],
            permissionType: (d.permissionType ?? "file") as "file" | "member",
          })),
        }),
  };
}

/**
 * Map a raw file. `permissionsComplete` is the important part: for a file in
 * a shared drive Google never inlines permissions, and for a My Drive file it
 * inlines them only when the caller can share the file. In both cases an
 * absent list means "not known yet", never "nobody has access", so the flag
 * records which it is and the scanner fills the gap with a second call.
 */
export function toFileRecord(raw: RawFile): DriveFileRecord | null {
  if (!raw.id) return null;
  const inShared = raw.driveId !== undefined;
  const inlined = raw.permissions !== undefined;
  const needsDirectFetch = inShared && raw.hasAugmentedPermissions === true;
  const sharedButUnlisted = !inShared && raw.shared === true && !inlined;

  return {
    id: raw.id,
    name: raw.name ?? "(untitled)",
    mimeType: raw.mimeType ?? "application/octet-stream",
    ...(raw.webViewLink === undefined ? {} : { webViewLink: raw.webViewLink }),
    ...(raw.modifiedTime === undefined ? {} : { modifiedTime: raw.modifiedTime }),
    ownerEmails: (raw.owners ?? []).flatMap((o) => (o.emailAddress ? [o.emailAddress] : [])),
    ...(raw.driveId === undefined ? {} : { driveId: raw.driveId }),
    ...(raw.trashed === undefined ? {} : { trashed: raw.trashed }),
    ...(raw.hasAugmentedPermissions === undefined
      ? {}
      : { hasAugmentedPermissions: raw.hasAugmentedPermissions }),
    permissions: (raw.permissions ?? []).flatMap((p) => {
      const mapped = toPermission(p);
      return mapped ? [mapped] : [];
    }),
    permissionsComplete: !needsDirectFetch && !sharedButUnlisted,
  };
}

export interface DriveApi {
  /** Every user in the tenant, including suspended and deleted accounts. */
  listUsers(): AsyncGenerator<readonly DirectoryUser[]>;
  /** The tenant's own domains: primary, secondary and aliases. */
  listDomains(): Promise<readonly string[]>;
  /** Files owned by the impersonated user, one page at a time. */
  listOwnedFiles(subject: string, startToken?: string): AsyncGenerator<FilePage>;
  /** Every shared drive in the tenant, read as a domain administrator. */
  listSharedDrives(): AsyncGenerator<readonly SharedDriveSummary[]>;
  /** The members of a shared drive, read as a domain administrator. */
  listDrivePermissions(driveId: string): Promise<readonly DrivePermission[]>;
  /** Files inside a shared drive the impersonated user can see. */
  listDriveFiles(driveId: string, subject: string, startToken?: string): AsyncGenerator<FilePage>;
  /** Permissions for one file, when they were not inlined in the listing. */
  listFilePermissions(fileId: string, subject: string): Promise<readonly DrivePermission[]>;
}

export interface RestDriveApiOptions {
  readonly http: GoogleHttp;
  /** The admin impersonated for directory and shared-drive-level reads. */
  readonly adminSubject?: string;
  readonly customer?: string;
  /**
   * Ask for the published-to-web view's permissions alongside the ordinary
   * ones. Published state is otherwise invisible in a permission list.
   */
  readonly includePublishedView?: boolean;
  /**
   * Read shared drives as a domain administrator. True in domain mode, where
   * it reaches every drive in the tenant without joining any. False in `me`
   * mode, which can only see drives the signed-in user already belongs to.
   */
  readonly domainAdmin?: boolean;
}

export class RestDriveApi implements DriveApi {
  readonly #http: GoogleHttp;
  readonly #admin: string | undefined;
  readonly #customer: string;
  readonly #published: boolean;
  readonly #domainAdmin: boolean;

  constructor(options: RestDriveApiOptions) {
    this.#http = options.http;
    this.#admin = options.adminSubject;
    this.#customer = options.customer ?? "my_customer";
    this.#published = options.includePublishedView ?? true;
    this.#domainAdmin = options.domainAdmin ?? options.adminSubject !== undefined;
  }

  get #publishedParam(): Record<string, string> {
    return this.#published ? { includePermissionsForView: "published" } : {};
  }

  /**
   * Active and suspended users come from the ordinary listing; recently
   * deleted ones only appear when `showDeleted` is set, and Google keeps them
   * visible for a limited window. Both passes are needed: a grant held by a
   * deleted account is invisible in the first and a suspended colleague is
   * absent from the second.
   */
  async *listUsers(): AsyncGenerator<readonly DirectoryUser[]> {
    for (const showDeleted of [false, true]) {
      yield* this.#usersPage(showDeleted);
    }
  }

  async *#usersPage(showDeleted: boolean): AsyncGenerator<readonly DirectoryUser[]> {
    interface Page {
      users?: {
        primaryEmail?: string;
        suspended?: boolean;
        archived?: boolean;
        deletionTime?: string;
      }[];
      nextPageToken?: string;
    }
    const pages = this.#http.paginate<Page, DirectoryUser>(
      {
        url: `${DIRECTORY_V1}/users`,
        cost: QUOTA_UNITS.list,
        ...(this.#admin ? { subject: this.#admin } : {}),
        params: {
          customer: this.#customer,
          maxResults: 500,
          showDeleted: String(showDeleted),
          projection: "basic",
          fields: "nextPageToken,users(primaryEmail,suspended,archived,deletionTime)",
        },
      },
      (page) => ({
        items: (page.users ?? []).flatMap((u) =>
          u.primaryEmail
            ? [
                {
                  email: u.primaryEmail.toLowerCase(),
                  suspended: u.suspended ?? false,
                  archived: u.archived ?? false,
                  deleted: showDeleted || u.deletionTime !== undefined,
                },
              ]
            : [],
        ),
        nextPageToken: page.nextPageToken,
      }),
    );
    for await (const page of pages) yield page.items;
  }

  async listDomains(): Promise<readonly string[]> {
    interface Page {
      domains?: { domainName?: string }[];
    }
    const page = await this.#http.get<Page>({
      url: `${DIRECTORY_V1}/customer/${this.#customer}/domains`,
      cost: QUOTA_UNITS.list,
      ...(this.#admin ? { subject: this.#admin } : {}),
      params: { fields: "domains(domainName)" },
    });
    return (page.domains ?? []).flatMap((d) =>
      d.domainName ? [d.domainName.toLowerCase()] : [],
    );
  }

  async *#files(
    params: Record<string, string | number | boolean | undefined>,
    subject: string,
    startToken?: string,
  ): AsyncGenerator<FilePage> {
    interface Page {
      files?: RawFile[];
      nextPageToken?: string;
      incompleteSearch?: boolean;
    }
    const pages = this.#http.paginate<Page, DriveFileRecord>(
      {
        url: `${DRIVE_V3}/files`,
        cost: QUOTA_UNITS.list,
        subject,
        params: { pageSize: 1000, fields: FILE_LIST_FIELDS, ...this.#publishedParam, ...params },
      },
      (page) => ({
        items: (page.files ?? []).flatMap((f) => {
          const mapped = toFileRecord(f);
          return mapped ? [mapped] : [];
        }),
        nextPageToken: page.nextPageToken,
        incompleteSearch: page.incompleteSearch,
      }),
      startToken,
    );

    for await (const page of pages) {
      yield {
        files: page.items,
        pageToken: page.pageToken,
        nextPageToken: page.nextPageToken,
        incompleteSearch: page.incompleteSearch,
      };
    }
  }

  /**
   * `'me' in owners` is what keeps the count honest. The default corpus
   * returns files owned by *or shared to* the user, so a file shared with ten
   * people would otherwise be counted ten times.
   */
  listOwnedFiles(subject: string, startToken?: string): AsyncGenerator<FilePage> {
    return this.#files(
      { q: "'me' in owners and trashed = false", corpora: "user" },
      subject,
      startToken,
    );
  }

  listDriveFiles(driveId: string, subject: string, startToken?: string): AsyncGenerator<FilePage> {
    return this.#files(
      {
        q: "trashed = false",
        corpora: "drive",
        driveId,
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
      },
      subject,
      startToken,
    );
  }

  async *listSharedDrives(): AsyncGenerator<readonly SharedDriveSummary[]> {
    interface Page {
      drives?: { id?: string; name?: string }[];
      nextPageToken?: string;
    }
    const pages = this.#http.paginate<Page, SharedDriveSummary>(
      {
        url: `${DRIVE_V3}/drives`,
        cost: QUOTA_UNITS.list,
        ...(this.#admin ? { subject: this.#admin } : {}),
        params: {
          pageSize: 100,
          useDomainAdminAccess: this.#domainAdmin,
          fields: "nextPageToken,drives(id,name)",
        },
      },
      (page) => ({
        items: (page.drives ?? []).flatMap((d) =>
          d.id ? [{ id: d.id, name: d.name ?? "(unnamed drive)" }] : [],
        ),
        nextPageToken: page.nextPageToken,
      }),
    );
    for await (const page of pages) yield page.items;
  }

  /**
   * Drive-level membership. `useDomainAdminAccess` is granted only when the
   * id names a shared drive and the caller administers the domain, which is
   * exactly this call: it is how every shared drive in the tenant can be read
   * without joining any of them.
   */
  async listDrivePermissions(driveId: string): Promise<readonly DrivePermission[]> {
    return this.#permissions(driveId, { useDomainAdminAccess: this.#domainAdmin }, this.#admin);
  }

  async listFilePermissions(fileId: string, subject: string): Promise<readonly DrivePermission[]> {
    return this.#permissions(fileId, {}, subject);
  }

  async #permissions(
    fileId: string,
    extra: Record<string, string | number | boolean | undefined>,
    subject: string | undefined,
  ): Promise<readonly DrivePermission[]> {
    interface Page {
      permissions?: RawPermission[];
      nextPageToken?: string;
    }
    const collected: DrivePermission[] = [];
    const pages = this.#http.paginate<Page, DrivePermission>(
      {
        url: `${DRIVE_V3}/files/${encodeURIComponent(fileId)}/permissions`,
        cost: QUOTA_UNITS.get,
        ...(subject ? { subject } : {}),
        params: {
          pageSize: 100,
          supportsAllDrives: true,
          fields: `nextPageToken,permissions(${PERMISSION_FIELDS})`,
          ...this.#publishedParam,
          ...extra,
        },
      },
      (page) => ({
        items: (page.permissions ?? []).flatMap((p) => {
          const mapped = toPermission(p);
          return mapped ? [mapped] : [];
        }),
        nextPageToken: page.nextPageToken,
      }),
    );
    for await (const page of pages) collected.push(...page.items);
    return collected;
  }
}
