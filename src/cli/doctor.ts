/**
 * `doctor`: make one of each call the scanner makes, and say plainly what
 * worked.
 *
 * Setting up domain-wide delegation is the hardest part of running this, and
 * Google's failures are terse: `unauthorized_client` can mean four different
 * mistakes. Each check here pairs the raw reason with the thing to go and fix.
 */

import type { DriveApi } from "../google/drive.js";
import { ApiError } from "../google/http.js";
import { ExhaustedError } from "../google/throttle.js";

export type CheckState = "ok" | "failed" | "skipped";

export interface CheckResult {
  readonly name: string;
  readonly state: CheckState;
  readonly detail: string;
  /** What to go and change, when there is something specific to say. */
  readonly hint?: string;
}

/** Translate a Google failure into the setup step that usually causes it. */
export function hintFor(error: unknown): string | undefined {
  const reason = error instanceof ApiError ? error.reason : "";
  const message = error instanceof Error ? error.message : String(error);
  const text = `${reason} ${message}`.toLowerCase();

  if (text.includes("unauthorized_client")) {
    return "The service account is not authorised for these scopes. In the Admin console: Security → Access and data control → API controls → Domain-wide delegation. Check the client ID and that both scopes are listed exactly.";
  }
  if (text.includes("invalid_grant")) {
    return "The impersonated account was rejected. Check --admin is a real, active address in this domain, and that it is a super-admin.";
  }
  if (text.includes("insufficientpermissions") || text.includes("insufficient permission")) {
    return "The credential is missing a scope. This tool needs drive.metadata.readonly and admin.directory.user.readonly.";
  }
  if (text.includes("accessnotconfigured") || text.includes("has not been used")) {
    return "An API is not enabled on the Cloud project. Enable both Google Drive API and Admin SDK API.";
  }
  if (text.includes("forbidden") || text.includes("403")) {
    return "Access was refused. The usual cause is that --admin is not a super-admin.";
  }
  if (text.includes("notfound") || text.includes("404")) {
    return "The resource was not found. For shared drives this usually means the account is not a member and the request was not made as a domain administrator.";
  }
  if (error instanceof ExhaustedError) {
    return "Google rate limited every attempt. Try again, or lower --concurrency.";
  }
  return undefined;
}

async function check(
  name: string,
  work: () => Promise<string>,
): Promise<CheckResult> {
  try {
    return { name, state: "ok", detail: await work() };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const hint = hintFor(error);
    return { name, state: "failed", detail, ...(hint ? { hint } : {}) };
  }
}

async function firstOf<T>(source: AsyncGenerator<readonly T[]>): Promise<readonly T[]> {
  for await (const batch of source) return batch;
  return [];
}

export interface DoctorOptions {
  readonly mode: "me" | "domain";
  /** The account whose own files are listed as the last check. */
  readonly subject: string;
}

/**
 * Checks run in the order the scanner needs them, and stop nothing: a later
 * check still runs when an earlier one fails, because knowing which calls work
 * is the whole point.
 */
export async function runDoctor(
  api: DriveApi,
  options: DoctorOptions,
): Promise<readonly CheckResult[]> {
  const results: CheckResult[] = [];

  if (options.mode === "domain") {
    results.push(
      await check("Read the domain list", async () => {
        const domains = await api.listDomains();
        if (domains.length === 0) throw new Error("no domains returned");
        return `${String(domains.length)} domain(s): ${domains.join(", ")}`;
      }),
    );
    results.push(
      await check("List accounts in the directory", async () => {
        const users = await firstOf(api.listUsers());
        if (users.length === 0) throw new Error("no accounts returned");
        const departed = users.filter((u) => u.suspended || u.deleted || u.archived).length;
        return `${String(users.length)} in the first page, ${String(departed)} suspended or gone`;
      }),
    );
  } else {
    results.push({
      name: "Read the domain list",
      state: "skipped",
      detail: "me mode does not read the directory",
    });
    results.push({
      name: "List accounts in the directory",
      state: "skipped",
      detail: "me mode does not read the directory",
    });
  }

  let firstDriveId: string | undefined;
  if (options.mode === "me") {
    // drives.list is not covered by drive.metadata.readonly, the one scope me
    // mode asks for. Reporting that as a failure would be telling the user to
    // fix something that is working as intended.
    results.push({
      name: "List shared drives",
      state: "skipped",
      detail: "me mode does not reach shared drives: that needs a wider scope than this tool asks for",
    });
  } else {
    results.push(
      await check("List shared drives", async () => {
        const drives = await firstOf(api.listSharedDrives());
        firstDriveId = drives[0]?.id;
        return drives.length === 0
          ? "none found (that is fine if there are none)"
          : `${String(drives.length)} in the first page`;
      }),
    );
  }

  if (firstDriveId === undefined) {
    results.push({
      name: "Read a shared drive's members",
      state: "skipped",
      detail: "no shared drive to try",
    });
  } else {
    const driveId = firstDriveId;
    results.push(
      await check("Read a shared drive's members", async () => {
        const members = await api.listDrivePermissions(driveId);
        return `${String(members.length)} member(s) on the first drive`;
      }),
    );
  }

  results.push(
    await check(`List files owned by ${options.subject}`, async () => {
      for await (const page of api.listOwnedFiles(options.subject)) {
        return `${String(page.files.length)} file(s) in the first page`;
      }
      return "no files returned";
    }),
  );

  return results;
}

export function renderChecks(results: readonly CheckResult[]): string {
  const mark: Record<CheckState, string> = { ok: "ok  ", failed: "FAIL", skipped: "--  " };
  const lines = results.map((result) => {
    const head = `${mark[result.state]} ${result.name}: ${result.detail}`;
    return result.hint ? `${head}\n       ${result.hint}` : head;
  });
  const failed = results.filter((r) => r.state === "failed").length;
  lines.push("");
  lines.push(
    failed === 0
      ? "Everything the scanner needs is reachable."
      : `${String(failed)} check(s) failed. A scan would be incomplete or would not start.`,
  );
  return lines.join("\n");
}
