/**
 * Command line parsing, kept apart from anything that talks to Google so the
 * rules below can be tested directly.
 */

import { parseArgs } from "node:util";
import { homedir } from "node:os";
import { join } from "node:path";

export type Command = "me" | "domain" | "report" | "doctor" | "help" | "version";

export interface Options {
  readonly command: Command;
  readonly dbPath: string;
  readonly outDir: string;
  readonly redact: boolean;
  readonly maxRows: number;
  readonly concurrency: number;
  readonly resume: boolean;
  readonly scanId: number | undefined;
  readonly unitsPerMinute: number;
  readonly serviceAccountKey: string | undefined;
  readonly adminSubject: string | undefined;
  readonly clientId: string | undefined;
  readonly clientSecret: string | undefined;
  readonly tokenPath: string;
  readonly noBrowser: boolean;
}

export class UsageError extends Error {}

export const HELP = `exposure-report — find files in Google Drive that are open to the wrong people

USAGE
  exposure-report me        [options]   scan your own Drive, with an ordinary Google sign-in
  exposure-report domain    [options]   scan every account and shared drive (Workspace admin)
  exposure-report report    [options]   re-render a report from a previous scan
  exposure-report doctor    [options]   check the credentials and say what is reachable

OPTIONS
  --db <path>            where the scan is stored            (default ./exposure.sqlite)
  --out <dir>            where the report is written         (default ./reports)
  --scan <id>            which scan to report on             (default the most recent)
  --redact               replace file names with hashes, and drop links
  --max-rows <n>         rows in the HTML table; the CSV always has all (default 500)
  --concurrency <n>      accounts scanned at once            (default 8)
  --units-per-minute <n> Google quota budget per minute      (default 600000)
  --resume               continue the last unfinished scan

  domain mode:
  --key <path>           service account key file   (env EXPOSURE_SERVICE_ACCOUNT_KEY)
  --admin <email>        admin to impersonate       (env EXPOSURE_ADMIN_SUBJECT)

  me mode:
  --client-id <id>       OAuth client id            (env EXPOSURE_OAUTH_CLIENT_ID)
  --client-secret <s>    OAuth client secret        (env EXPOSURE_OAUTH_CLIENT_SECRET)
  --token <path>         where the refresh token is kept
  --no-browser           print the sign-in URL instead of opening a browser

This tool is read-only. It asks Google only for metadata scopes and refuses to
start if it is given a credential that could change anything.
`;

function positiveInt(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new UsageError(`--${name} must be a whole number of at least 1`);
  }
  return parsed;
}

export function defaultTokenPath(): string {
  return join(homedir(), ".config", "exposure-report", "token.json");
}

export function parse(argv: readonly string[], env: NodeJS.ProcessEnv = {}): Options {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    strict: true,
    options: {
      db: { type: "string" },
      out: { type: "string" },
      scan: { type: "string" },
      redact: { type: "boolean" },
      "max-rows": { type: "string" },
      concurrency: { type: "string" },
      "units-per-minute": { type: "string" },
      resume: { type: "boolean" },
      key: { type: "string" },
      admin: { type: "string" },
      "client-id": { type: "string" },
      "client-secret": { type: "string" },
      token: { type: "string" },
      "no-browser": { type: "boolean" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean" },
    },
  });

  const first = positionals[0];
  let command: Command;
  // --version is checked first: it comes with no positional, and "no
  // positional" is also what means help.
  if (values.version === true || first === "version") command = "version";
  else if (values.help === true || first === "help" || first === undefined) command = "help";
  else if (first === "me" || first === "domain" || first === "report" || first === "doctor") {
    command = first;
  }
  else throw new UsageError(`unknown command "${first}"`);

  const scanValue = values.scan;
  const scanId = scanValue === undefined ? undefined : positiveInt(scanValue, 1, "scan");

  return {
    command,
    dbPath: values.db ?? "./exposure.sqlite",
    outDir: values.out ?? "./reports",
    redact: values.redact === true,
    maxRows: positiveInt(values["max-rows"], 500, "max-rows"),
    concurrency: positiveInt(values.concurrency, 8, "concurrency"),
    resume: values.resume === true,
    scanId,
    unitsPerMinute: positiveInt(values["units-per-minute"], 600_000, "units-per-minute"),
    serviceAccountKey: values.key ?? env["EXPOSURE_SERVICE_ACCOUNT_KEY"],
    adminSubject: values.admin ?? env["EXPOSURE_ADMIN_SUBJECT"],
    clientId: values["client-id"] ?? env["EXPOSURE_OAUTH_CLIENT_ID"],
    clientSecret: values["client-secret"] ?? env["EXPOSURE_OAUTH_CLIENT_SECRET"],
    tokenPath: values.token ?? defaultTokenPath(),
    noBrowser: values["no-browser"] === true,
  };
}

/** Check the options a command actually needs, before any network call. */
export function validate(options: Options): void {
  if (options.command === "doctor") {
    const hasServiceAccount = Boolean(options.serviceAccountKey && options.adminSubject);
    const hasOAuth = Boolean(options.clientId && options.clientSecret);
    if (!hasServiceAccount && !hasOAuth) {
      throw new UsageError(
        "doctor needs either --key with --admin (domain mode) or --client-id with --client-secret (me mode)",
      );
    }
    return;
  }
  if (options.command === "domain") {
    if (!options.serviceAccountKey) {
      throw new UsageError("domain mode needs --key (or EXPOSURE_SERVICE_ACCOUNT_KEY)");
    }
    if (!options.adminSubject) {
      throw new UsageError("domain mode needs --admin (or EXPOSURE_ADMIN_SUBJECT)");
    }
  }
  if (options.command === "me") {
    if (!options.clientId || !options.clientSecret) {
      throw new UsageError(
        "me mode needs --client-id and --client-secret (or EXPOSURE_OAUTH_CLIENT_ID / EXPOSURE_OAUTH_CLIENT_SECRET)",
      );
    }
  }
}
