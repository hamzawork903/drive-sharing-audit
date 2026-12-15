#!/usr/bin/env node
/**
 * The command line entry point: wire the pieces together, write two files,
 * print what happened. All the logic worth testing lives elsewhere.
 */

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { readServiceAccountKey, ServiceAccountTokens } from "../auth/service-account.js";
import { UserTokens } from "../auth/oauth.js";
import { WriteScopeRefused } from "../auth/scopes.js";
import { Scanner } from "../core/scan.js";
import type { ProgressEvent } from "../core/scan.js";
import { RestDriveApi } from "../google/drive.js";
import { GoogleHttp } from "../google/http.js";
import type { TokenSource } from "../google/http.js";
import { QuotaBucket } from "../google/throttle.js";
import { renderCsv } from "../report/csv.js";
import { renderHtml } from "../report/html.js";
import { buildReport } from "../report/model.js";
import { ScanStore } from "../store/db.js";
import { HELP, parse, UsageError, validate } from "./args.js";
import { renderChecks, runDoctor } from "./doctor.js";
import type { Options } from "./args.js";

const VERSION = "0.1.0";

function say(message: string): void {
  process.stderr.write(`${message}\n`);
}

function progress(): (event: ProgressEvent) => void {
  let files = 0;
  let lastPhase = "";
  return (event) => {
    files += event.files ?? 0;
    if (event.message && event.phase === "my-drive") {
      say(`  ! ${event.subject ?? "unknown"}: ${event.message}`);
      return;
    }
    if (event.phase !== lastPhase) {
      lastPhase = event.phase;
      say(`- ${event.phase}`);
    }
    if (files > 0 && files % 1000 === 0) say(`  ${String(files)} files so far`);
  };
}

async function writeReport(store: ScanStore, scanId: number, options: Options): Promise<void> {
  const model = buildReport(store, scanId, {
    redact: options.redact,
    maxRows: options.maxRows,
  });
  await mkdir(options.outDir, { recursive: true });
  const htmlPath = join(options.outDir, `scan-${String(scanId)}.html`);
  const csvPath = join(options.outDir, `scan-${String(scanId)}.csv`);
  await writeFile(htmlPath, renderHtml(model), "utf8");
  await writeFile(csvPath, renderCsv(model), "utf8");

  say("");
  say(`${String(model.filesExposed)} of ${String(model.filesScanned)} files are reachable from outside.`);
  say(
    `  critical ${String(model.bySeverity.critical)} · high ${String(model.bySeverity.high)} · medium ${String(model.bySeverity.medium)}`,
  );
  if (model.coverage.partial) {
    say("  This scan did not see everything; the report explains what it missed.");
  }
  say("");
  say(`Report: ${htmlPath}`);
  say(`CSV:    ${csvPath}`);
  if (!options.redact) {
    say("These files contain real file names and addresses. Keep them where you keep company data.");
  }
}

function httpFor(tokens: TokenSource, options: Options): GoogleHttp {
  return new GoogleHttp({
    tokens,
    bucket: new QuotaBucket({ unitsPerMinute: options.unitsPerMinute }),
    userAgent: `drive-sharing-audit/${VERSION}`,
  });
}

/** Build the API client and work out whose files the scan starts from. */
async function connect(
  options: Options,
): Promise<{ api: RestDriveApi; subject: string; mode: "me" | "domain" }> {
  if (options.clientId && options.clientSecret && options.command !== "domain") {
    const tokens = new UserTokens({
      clientId: options.clientId,
      clientSecret: options.clientSecret,
      tokenPath: options.tokenPath,
      noBrowser: options.noBrowser,
      log: say,
    });
    const subject = await tokens.whoami();
    return {
      api: new RestDriveApi({ http: httpFor(tokens, options), domainAdmin: false }),
      subject,
      mode: "me",
    };
  }

  const key = await readServiceAccountKey(options.serviceAccountKey!);
  const adminSubject = options.adminSubject!;
  const tokens = new ServiceAccountTokens({ key, defaultSubject: adminSubject });
  return {
    api: new RestDriveApi({
      http: httpFor(tokens, options),
      adminSubject,
      domainAdmin: true,
    }),
    subject: adminSubject,
    mode: "domain",
  };
}

async function runDoctorCommand(options: Options): Promise<number> {
  const { api, subject, mode } = await connect(options);
  say(`Checking ${mode} mode as ${subject}.`);
  say("");
  const results = await runDoctor(api, { mode, subject });
  process.stdout.write(`${renderChecks(results)}\n`);
  return results.some((r) => r.state === "failed") ? 1 : 0;
}

async function runScan(options: Options): Promise<void> {
  const store = new ScanStore(options.dbPath);
  try {
    const resumeId = options.resume ? store.latestUnfinishedScan()?.id : undefined;
    if (options.resume && resumeId === undefined) {
      say("Nothing to resume; starting a new scan.");
    }

    let api: RestDriveApi;
    let subject: string | undefined;

    if (options.command === "me") {
      const tokens = new UserTokens({
        clientId: options.clientId!,
        clientSecret: options.clientSecret!,
        tokenPath: options.tokenPath,
        noBrowser: options.noBrowser,
        log: say,
      });
      subject = await tokens.whoami();
      say(`Scanning the Drive of ${subject}.`);
      api = new RestDriveApi({ http: httpFor(tokens, options), domainAdmin: false });
    } else {
      const key = await readServiceAccountKey(options.serviceAccountKey!);
      const tokens = new ServiceAccountTokens({ key, defaultSubject: options.adminSubject! });
      say(`Scanning the whole domain as ${options.adminSubject!}.`);
      api = new RestDriveApi({
        http: httpFor(tokens, options),
        adminSubject: options.adminSubject!,
        domainAdmin: true,
      });
    }

    const scanner = new Scanner(api, store);
    const result = await scanner.run({
      mode: options.command === "me" ? "me" : "domain",
      concurrency: options.concurrency,
      onProgress: progress(),
      ...(subject ? { subject } : {}),
      ...(options.adminSubject ? { adminSubject: options.adminSubject } : {}),
      ...(resumeId === undefined ? {} : { resumeScanId: resumeId }),
    });

    await writeReport(store, result.scanId, options);
  } finally {
    store.close();
  }
}

async function runReport(options: Options): Promise<void> {
  const store = new ScanStore(options.dbPath);
  try {
    const scanId = options.scanId ?? store.latestScan() ?? undefined;
    if (scanId === undefined) {
      throw new UsageError(`${options.dbPath} holds no scans yet; run a scan first`);
    }
    // Reporting on a scan that is not there must fail loudly. Rendering an
    // empty report would say "nothing is exposed", which is the one thing
    // this tool must never say without having looked.
    if (!store.scanExists(scanId)) {
      throw new UsageError(`${options.dbPath} has no scan ${String(scanId)}`);
    }
    await writeReport(store, scanId, options);
  } finally {
    store.close();
  }
}

export async function main(argv: readonly string[]): Promise<number> {
  let options: Options;
  try {
    options = parse(argv, process.env);
    validate(options);
  } catch (error) {
    say(error instanceof Error ? error.message : String(error));
    say("");
    say(HELP);
    return 2;
  }

  if (options.command === "help") {
    process.stdout.write(HELP);
    return 0;
  }
  if (options.command === "version") {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }

  try {
    if (options.command === "doctor") return await runDoctorCommand(options);
    if (options.command === "report") await runReport(options);
    else await runScan(options);
    return 0;
  } catch (error) {
    if (error instanceof WriteScopeRefused) {
      say(error.message);
      return 3;
    }
    if (error instanceof UsageError) {
      // A usage problem found after parsing, such as naming a scan that is
      // not in the database. The message is specific; the help text is not.
      say(error.message);
      return 2;
    }
    say(`failed: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

const invoked = process.argv[1] !== undefined && import.meta.url.endsWith("main.js");
if (invoked) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      say(`failed: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    });
}
