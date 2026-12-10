/**
 * CSV export: every finding, one per row, for people who want to sort and
 * filter in a spreadsheet. The HTML report caps its table; this never does.
 */

import type { ReportModel } from "./model.js";

const COLUMNS = [
  "severity",
  "category",
  "file_name",
  "file_id",
  "owner",
  "grantee",
  "role",
  "writable",
  "reason",
  "modified_time",
  "drive_id",
  "link",
] as const;

/**
 * Quote a field for CSV. A leading =, +, - or @ is prefixed with a single
 * quote: spreadsheet software treats those as formulas, and file names and
 * email addresses here come from a company's own Drive, so a name like
 * `=HYPERLINK(...)` must not execute when the report is opened.
 */
export function csvField(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) text = `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function renderCsv(model: ReportModel): string {
  const lines = [COLUMNS.join(",")];
  for (const row of model.rows) {
    lines.push(
      [
        row.finding.severity,
        row.finding.category,
        row.fileName,
        row.finding.fileId,
        row.owner,
        row.finding.grantee,
        row.finding.role,
        row.finding.writable,
        row.finding.reason,
        row.modifiedTime,
        row.driveId,
        row.link,
      ]
        .map(csvField)
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}
