/**
 * The report model: everything the HTML and CSV outputs need, computed once.
 *
 * Coverage comes first in this structure for the same reason it comes first
 * in the rendered report. A number like "312 files are public" is only worth
 * reading next to what the scan could not see, so the two are never separated.
 */

import { createHash } from "node:crypto";

import { emailDomain } from "../core/domains.js";
import type { Finding, FindingCategory, Severity } from "../core/types.js";
import type { NoteKind, ScanStore } from "../store/db.js";

export interface Coverage {
  readonly usersTotal: number;
  readonly usersScanned: number;
  readonly usersSkipped: number;
  readonly usersFailed: number;
  readonly drivesTotal: number;
  readonly drivesFileLevel: number;
  readonly filesDegraded: number;
  readonly incompleteSearches: number;
  /** True when anything at all limited what the scan could see. */
  readonly partial: boolean;
  readonly notes: readonly { kind: NoteKind; subject: string; detail: string }[];
}

export interface FindingRow {
  readonly finding: Finding;
  readonly fileName: string;
  readonly owner: string | null;
  readonly link: string | null;
  readonly modifiedTime: string | null;
  readonly driveId: string | null;
}

export interface ReportModel {
  readonly scanId: number;
  /** How the scan was run: "me" or "domain". */
  readonly mode: string;
  /** True when the scan never reached the end. */
  readonly interrupted: boolean;
  readonly generatedAt: string;
  readonly tenantDomains: readonly string[];
  readonly coverage: Coverage;
  readonly filesScanned: number;
  readonly findingsTotal: number;
  /** Distinct files with at least one finding. */
  readonly filesExposed: number;
  readonly bySeverity: Readonly<Record<Severity, number>>;
  readonly byCategory: Readonly<Record<FindingCategory, number>>;
  readonly topExternalDomains: readonly { domain: string; files: number }[];
  readonly rows: readonly FindingRow[];
}

export interface BuildOptions {
  /** Replace file names with a stable hash, for a shareable report. */
  readonly redact?: boolean;
  /** Cap the rows rendered in the table. The CSV always holds everything. */
  readonly maxRows?: number;
  readonly generatedAt?: Date;
}

const SEVERITIES: readonly Severity[] = ["critical", "high", "medium", "low"];

const CATEGORIES: readonly FindingCategory[] = [
  "public-discoverable",
  "public-link",
  "published-web",
  "external-domain",
  "external-user",
  "personal-account",
  "departed-access",
  "owned-by-departed",
];

/** A stable stand-in for a file name, so a redacted report is still groupable. */
export function redactName(name: string): string {
  return `file-${createHash("sha256").update(name).digest("hex").slice(0, 10)}`;
}

/** The outside domain a finding points at, if it points at one. */
export function externalDomainOf(finding: Finding): string | null {
  if (!finding.grantee) return null;
  if (finding.category === "external-domain") return finding.grantee.toLowerCase();
  if (finding.category === "external-user" || finding.category === "personal-account") {
    return emailDomain(finding.grantee);
  }
  return null;
}

export function buildReport(
  store: ScanStore,
  scanId: number,
  options: BuildOptions = {},
): ReportModel {
  const info = store.scanInfo(scanId);
  const findings = store.listFindings(scanId);
  const users = store.listUsers(scanId);
  const drives = store.listDrives(scanId);
  const notes = store.listNotes(scanId);

  const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<Severity, number>;
  const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<
    FindingCategory,
    number
  >;
  const domainCounts = new Map<string, Set<string>>();
  const exposed = new Set<string>();

  for (const finding of findings) {
    bySeverity[finding.severity] += 1;
    byCategory[finding.category] += 1;
    exposed.add(finding.fileId);
    const domain = externalDomainOf(finding);
    if (domain) {
      const set = domainCounts.get(domain) ?? new Set<string>();
      set.add(finding.fileId);
      domainCounts.set(domain, set);
    }
  }

  const rows: FindingRow[] = [];
  for (const finding of findings.slice(0, options.maxRows ?? findings.length)) {
    const file = store.file(scanId, finding.fileId);
    const name = file?.name ?? finding.fileId;
    rows.push({
      finding,
      fileName: options.redact ? redactName(name) : name,
      owner: file?.owner ?? null,
      link: options.redact ? null : (file?.webViewLink ?? null),
      modifiedTime: file?.modifiedTime ?? null,
      driveId: file?.driveId ?? null,
    });
  }

  const skipped = users.filter((u) => u.state === "skipped").length;
  const failed = users.filter((u) => u.state === "failed").length;
  const filesDegraded = notes.filter((n) => n.kind === "permissions-degraded").length;
  const incompleteSearches = notes.filter((n) => n.kind === "incomplete-search").length;
  const drivesFileLevel = drives.filter((d) => d.fileLevelScanned).length;

  const coverage: Coverage = {
    usersTotal: users.length,
    usersScanned: users.filter((u) => u.state === "done").length,
    usersSkipped: skipped,
    usersFailed: failed,
    drivesTotal: drives.length,
    drivesFileLevel,
    filesDegraded,
    incompleteSearches,
    partial:
      (info ? !info.finished : false) ||
      // me mode never reaches shared drives. For a personal account there are
      // none to miss, but for a Workspace user there may be many, and a scan
      // that says it saw everything while a note says otherwise is worse than
      // one that admits the gap.
      notes.some((n) => n.kind === "me-mode-no-shared-drives") ||
      skipped > 0 ||
      failed > 0 ||
      filesDegraded > 0 ||
      incompleteSearches > 0 ||
      drivesFileLevel < drives.length,
    notes,
  };

  return {
    scanId,
    mode: info?.mode ?? "unknown",
    interrupted: info ? !info.finished : false,
    generatedAt: (options.generatedAt ?? new Date()).toISOString(),
    tenantDomains: store.tenantDomains(scanId),
    coverage,
    filesScanned: store.countFiles(scanId),
    findingsTotal: findings.length,
    filesExposed: exposed.size,
    bySeverity,
    byCategory,
    topExternalDomains: [...domainCounts.entries()]
      .map(([domain, files]) => ({ domain, files: files.size }))
      .sort((a, b) => b.files - a.files || a.domain.localeCompare(b.domain))
      .slice(0, 10),
    rows,
  };
}
