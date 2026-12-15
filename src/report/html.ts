/**
 * The HTML report: one self-contained file, no external resources, opens
 * offline from a file:// URL.
 *
 * Two rules shape the layout. Coverage is printed before any headline number,
 * because a count of exposed files means nothing without what the scan could
 * not see. And severity never relies on colour: each band carries its own
 * word and shape, so the report survives colour blindness, printing and a
 * screenshot pasted into a chat.
 */

import type { FindingCategory, Severity } from "../core/types.js";
import type { ReportModel } from "./model.js";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};

/** A shape as well as a colour, so the band is never colour alone. */
const SEVERITY_MARK: Record<Severity, string> = {
  critical: "▲",
  high: "■",
  medium: "●",
  low: "▬",
};

const CATEGORY_LABEL: Record<FindingCategory, string> = {
  "public-discoverable": "Public and findable in search",
  "public-link": "Anyone with the link",
  "published-web": "Published to the web",
  "external-domain": "Shared with an outside company",
  "external-user": "Shared with an outside person",
  "personal-account": "Shared with a personal account",
  "departed-access": "Access held by departed staff",
  "owned-by-departed": "Owned by departed staff",
};

const NOTE_LABEL: Record<string, string> = {
  "user-skipped": "Users not scanned",
  "user-failed": "Users that failed",
  "incomplete-search": "Partial searches reported by Drive",
  "permissions-degraded": "Files whose permissions could not be read",
  "drive-members-only": "Shared drives covered by membership only",
  "me-mode-no-shared-drives": "Shared drives not covered (me mode)",
};

function number(value: number): string {
  return value.toLocaleString("en-GB");
}

function plural(count: number, one: string, many: string): string {
  return `${number(count)} ${count === 1 ? one : many}`;
}

function shortDate(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : date.toISOString().slice(0, 10);
}

const STYLE = `
:root {
  color-scheme: light dark;
  --surface: #ffffff;
  --plane: #f9f9f9;
  --ink: #191919;
  --ink-2: #666666;
  --grid: #e7e7e7;
  --rule: #c2c2c2;
  --ring: rgba(11,11,11,0.10);
  --bar: #257de0;
  --bar-track: #cce3fd;
  --critical: #dc3c3d;
  --high: #f18a59;
  --medium: #fbb315;
  --good: #0aac23;
}
@media (prefers-color-scheme: dark) {
  :root {
    --surface: #191919;
    --plane: #0b0b0b;
    --ink: #efefef;
    --ink-2: #9c9c9c;
    --grid: #303030;
    --rule: #474747;
    --ring: rgba(255,255,255,0.10);
    --bar: #338ced;
    --bar-track: #1757ac;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 32px 24px 64px;
  background: var(--plane);
  color: var(--ink);
  font: 15px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif;
}
main { max-width: 1100px; margin: 0 auto; }
h1 { font-size: 22px; margin: 0 0 4px; }
h2 { font-size: 15px; letter-spacing: .02em; text-transform: uppercase; color: var(--ink-2); margin: 36px 0 12px; }
.sub { color: var(--ink-2); font-size: 13px; margin: 0 0 28px; }
.card {
  background: var(--surface);
  border: 1px solid var(--ring);
  border-radius: 10px;
  padding: 18px 20px;
}
.coverage { border-left: 3px solid var(--good); }
.coverage.partial { border-left-color: var(--medium); }
.coverage h3 { margin: 0 0 8px; font-size: 15px; }
.coverage ul { margin: 8px 0 0; padding-left: 18px; color: var(--ink-2); font-size: 13px; }
.coverage li { margin: 2px 0; }
.hero { display: flex; align-items: baseline; gap: 14px; margin: 28px 0 8px; }
.hero .figure { font-size: 52px; font-weight: 600; line-height: 1; }
.hero .of { color: var(--ink-2); font-size: 14px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; }
.tile { background: var(--surface); border: 1px solid var(--ring); border-radius: 10px; padding: 14px 16px; }
.tile .label { display: flex; align-items: center; gap: 7px; color: var(--ink-2); font-size: 13px; }
.tile .value { font-size: 28px; font-weight: 600; margin-top: 6px; }
.mark { font-size: 11px; line-height: 1; }
.mark.critical { color: var(--critical); }
.mark.high { color: var(--high); }
.mark.medium { color: var(--medium); }
.mark.low { color: var(--good); }
.bars { display: grid; gap: 10px; }
.bar-row { display: grid; grid-template-columns: minmax(120px, 210px) 1fr auto; align-items: center; gap: 12px; }
.bar-name { color: var(--ink); font-size: 13px; overflow-wrap: anywhere; }
.bar-track { background: var(--bar-track); border-radius: 4px; height: 10px; }
.bar-fill { background: var(--bar); border-radius: 4px; height: 10px; min-width: 3px; }
.bar-value { font-size: 13px; color: var(--ink-2); font-variant-numeric: tabular-nums; }
table { width: 100%; border-collapse: collapse; background: var(--surface); border: 1px solid var(--ring); border-radius: 10px; overflow: hidden; }
th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--grid); font-size: 13px; vertical-align: top; }
th { color: var(--ink-2); font-weight: 600; white-space: nowrap; }
tr:last-child td { border-bottom: 0; }
td.num, th.num { font-variant-numeric: tabular-nums; white-space: nowrap; }
.sev { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
a { color: inherit; }
.empty { color: var(--ink-2); font-style: italic; }
footer { margin-top: 44px; padding-top: 18px; border-top: 1px solid var(--rule); color: var(--ink-2); font-size: 12.5px; }
footer ol { padding-left: 18px; }
`;

function severityCell(severity: Severity): string {
  return `<span class="sev"><span class="mark ${severity}" aria-hidden="true">${SEVERITY_MARK[severity]}</span>${SEVERITY_LABEL[severity]}</span>`;
}

function coverageSection(model: ReportModel): string {
  const c = model.coverage;
  const lines: string[] = [];

  if (c.usersTotal > 0) {
    lines.push(
      `${number(c.usersScanned)} of ${number(c.usersTotal)} accounts scanned` +
        (c.usersSkipped > 0 ? `, ${number(c.usersSkipped)} skipped` : "") +
        (c.usersFailed > 0 ? `, ${number(c.usersFailed)} failed` : ""),
    );
  }
  if (c.drivesTotal > 0) {
    lines.push(
      `${number(c.drivesFileLevel)} of ${plural(c.drivesTotal, "shared drive", "shared drives")} scanned file by file; ` +
        `membership was read for all ${number(c.drivesTotal)}`,
    );
  }
  if (c.filesDegraded > 0) {
    lines.push(`${plural(c.filesDegraded, "file", "files")} whose permissions could not be read`);
  }
  if (c.incompleteSearches > 0) {
    lines.push(`${plural(c.incompleteSearches, "listing", "listings")} Drive reported as partial`);
  }

  if (model.interrupted) {
    lines.unshift("This scan was interrupted and never finished");
  }

  const headline = c.partial
    ? "This scan did not see everything"
    : "This scan covered everything it was asked to";

  const grouped = new Map<string, number>();
  for (const note of c.notes) grouped.set(note.kind, (grouped.get(note.kind) ?? 0) + 1);
  const detail = [...grouped.entries()]
    .map(([kind, count]) => `<li>${escapeHtml(NOTE_LABEL[kind] ?? kind)}: ${number(count)}</li>`)
    .join("");

  return `<section class="card coverage${c.partial ? " partial" : ""}">
  <h3>${escapeHtml(headline)}</h3>
  <div>${lines.length > 0 ? lines.map((l) => escapeHtml(l)).join("<br>") : "No coverage limits recorded."}</div>
  ${detail ? `<ul>${detail}</ul>` : ""}
</section>`;
}

function tiles(model: ReportModel): string {
  const order: Severity[] = ["critical", "high", "medium"];
  const cells = order
    .map(
      (severity) => `<div class="tile">
    <div class="label"><span class="mark ${severity}" aria-hidden="true">${SEVERITY_MARK[severity]}</span>${SEVERITY_LABEL[severity]}</div>
    <div class="value">${number(model.bySeverity[severity])}</div>
  </div>`,
    )
    .join("\n  ");
  return `<div class="tiles">\n  ${cells}\n</div>`;
}

function categoryTable(model: ReportModel): string {
  const rows = (Object.entries(model.byCategory) as [FindingCategory, number][])
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .map(
      ([category, count]) =>
        `<tr><td>${escapeHtml(CATEGORY_LABEL[category])}</td><td class="num">${number(count)}</td></tr>`,
    )
    .join("\n    ");

  if (!rows) return `<p class="empty">No exposure found.</p>`;
  return `<table>
  <thead><tr><th>What was found</th><th class="num">Findings</th></tr></thead>
  <tbody>
    ${rows}
  </tbody>
</table>`;
}

function domainBars(model: ReportModel): string {
  if (model.topExternalDomains.length === 0) {
    return `<p class="empty">No files are shared outside your domains.</p>`;
  }
  const max = Math.max(...model.topExternalDomains.map((d) => d.files));
  const rows = model.topExternalDomains
    .map((entry) => {
      const width = Math.max(1, Math.round((entry.files / max) * 100));
      return `<div class="bar-row">
    <div class="bar-name">${escapeHtml(entry.domain)}</div>
    <div class="bar-track"><div class="bar-fill" style="width:${String(width)}%"></div></div>
    <div class="bar-value">${number(entry.files)}</div>
  </div>`;
    })
    .join("\n  ");
  return `<div class="bars">\n  ${rows}\n</div>`;
}

function findingsTable(model: ReportModel): string {
  if (model.rows.length === 0) return `<p class="empty">Nothing to list.</p>`;
  const rows = model.rows
    .map((row) => {
      const name = escapeHtml(row.fileName);
      const cell = row.link
        ? `<a href="${escapeHtml(row.link)}" rel="noreferrer noopener">${name}</a>`
        : name;
      return `<tr>
      <td>${severityCell(row.finding.severity)}</td>
      <td>${cell}</td>
      <td>${escapeHtml(CATEGORY_LABEL[row.finding.category])}</td>
      <td>${escapeHtml(row.finding.grantee ?? "—")}</td>
      <td>${row.finding.writable ? "Can edit" : "Can view"}</td>
      <td>${escapeHtml(row.owner ?? "—")}</td>
      <td class="num">${escapeHtml(shortDate(row.modifiedTime))}</td>
    </tr>`;
    })
    .join("\n    ");

  return `<table>
  <thead><tr>
    <th>Severity</th><th>File</th><th>Why</th><th>Who</th><th>Access</th><th>Owner</th><th class="num">Modified</th>
  </tr></thead>
  <tbody>
    ${rows}
  </tbody>
</table>`;
}

export function renderHtml(model: ReportModel): string {
  const domains = model.tenantDomains.length > 0 ? model.tenantDomains.join(", ") : "not recorded";
  const capped = model.findingsTotal > model.rows.length;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Drive exposure report</title>
<style>${STYLE}</style>
</head>
<body>
<main>
  <h1>Drive exposure report</h1>
  <p class="sub">Scan ${number(model.scanId)} · ${escapeHtml(model.mode)} mode · generated ${escapeHtml(model.generatedAt.slice(0, 16).replace("T", " "))} UTC · your domains: ${escapeHtml(domains)}</p>

  ${coverageSection(model)}

  <div class="hero">
    <div class="figure">${number(model.filesExposed)}</div>
    <div class="of">files are reachable by someone outside your organisation,<br>out of ${number(model.filesScanned)} scanned</div>
  </div>

  <h2>By severity</h2>
  ${tiles(model)}

  <h2>What was found</h2>
  ${categoryTable(model)}

  <h2>Outside domains with the most access</h2>
  ${domainBars(model)}

  <h2>Findings${capped ? ` (first ${number(model.rows.length)} of ${number(model.findingsTotal)}; the CSV has them all)` : ""}</h2>
  ${findingsTable(model)}

  <footer>
    <p><strong>Read this before acting on it.</strong></p>
    <ol>
      <li>A scan is a point in time. Sharing can change the moment it finishes, so check a file before you act on it.</li>
      <li>Files owned by deleted accounts are not here: when a Google account is deleted its Drive goes with it unless the data was transferred.</li>
      <li>Suspended accounts cannot be impersonated, so files they own appear only where a colleague can also see them.</li>
      <li>Personal-account detection uses a hand-maintained list of consumer email domains. It will miss some and mislabel others.</li>
      <li>This tool reads permissions, not content. It cannot tell you whether an exposed file is sensitive.</li>
    </ol>
    <p>Generated by drive-sharing-audit. Read-only: nothing in your Drive was changed.</p>
  </footer>
</main>
</body>
</html>
`;
}
