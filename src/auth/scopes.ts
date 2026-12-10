/**
 * The scopes this tool asks for, and the refusal that keeps it honest.
 *
 * v0.1 is read-only, and that is not a promise in a README: a credential
 * carrying a write scope is rejected before a single call is made. When
 * fixes ship in a later version they will need their own explicit opt-in.
 */

export const READ_SCOPES = [
  "https://www.googleapis.com/auth/drive.metadata.readonly",
  "https://www.googleapis.com/auth/admin.directory.user.readonly",
] as const;

/** Scopes for `me` mode, which never touches the directory. */
export const ME_SCOPES = ["https://www.googleapis.com/auth/drive.metadata.readonly"] as const;

const WRITE_MARKERS = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/drive.appdata",
  "https://www.googleapis.com/auth/admin.directory.user",
];

/**
 * True when a scope grants more than reading metadata. The full `drive` scope
 * is the trap: it looks like the obvious choice and it allows every write.
 */
export function isWriteScope(scope: string): boolean {
  const trimmed = scope.trim();
  if (trimmed.endsWith(".readonly")) return false;
  return WRITE_MARKERS.includes(trimmed);
}

export class WriteScopeRefused extends Error {
  constructor(scopes: readonly string[]) {
    super(
      `refusing to run: these scopes allow changes, and this tool is read-only: ${scopes.join(", ")}`,
    );
    this.name = "WriteScopeRefused";
  }
}

/** Throw unless every scope is read-only. */
export function assertReadOnly(scopes: readonly string[]): void {
  const offenders = scopes.filter(isWriteScope);
  if (offenders.length > 0) throw new WriteScopeRefused(offenders);
}
