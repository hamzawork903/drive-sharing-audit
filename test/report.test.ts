import { describe, expect, it } from "vitest";

import { renderCsv, csvField } from "../src/report/csv.js";
import { escapeHtml, renderHtml } from "../src/report/html.js";
import { buildReport, externalDomainOf, redactName } from "../src/report/model.js";
import { ScanStore } from "../src/store/db.js";
import type { Finding } from "../src/core/types.js";

const AT = new Date("2026-12-09T12:00:00.000Z");

function seeded(): { store: ScanStore; scanId: number } {
  const store = new ScanStore(":memory:");
  const scanId = store.startScan("domain", ["example.com"]);
  store.putUsers(scanId, [
    { email: "jo@example.com", suspended: false, archived: false, deleted: false },
    { email: "dana@example.com", suspended: true, archived: false, deleted: false },
  ]);
  store.setUserState(scanId, "jo@example.com", "done");
  store.setUserState(scanId, "dana@example.com", "skipped", "account suspended");
  store.addNote(scanId, "user-skipped", "dana@example.com", "account suspended");

  store.putFiles(scanId, [
    {
      fileId: "f1",
      name: "Salary review 2026",
      mimeType: "application/vnd.google-apps.spreadsheet",
      webViewLink: "https://drive.example.com/f1",
      modifiedTime: "2026-10-02T09:00:00.000Z",
      owner: "jo@example.com",
      driveId: null,
      permissionsComplete: true,
    },
    {
      fileId: "f2",
      name: "Agency brief",
      mimeType: "application/vnd.google-apps.document",
      webViewLink: null,
      modifiedTime: null,
      owner: "jo@example.com",
      driveId: null,
      permissionsComplete: true,
    },
  ]);

  const findings: Finding[] = [
    {
      fileId: "f1",
      category: "public-discoverable",
      severity: "critical",
      permissionId: "p1",
      grantee: "anyone",
      role: "reader",
      writable: false,
      reason: "anyone on the internet can find this in search",
    },
    {
      fileId: "f2",
      category: "external-user",
      severity: "medium",
      permissionId: "p2",
      grantee: "kim@agency.example.net",
      role: "writer",
      writable: true,
      reason: "shared with agency.example.net",
    },
    {
      fileId: "f1",
      category: "external-user",
      severity: "medium",
      permissionId: "p3",
      grantee: "lee@agency.example.net",
      role: "reader",
      writable: false,
      reason: "shared with agency.example.net",
    },
  ];
  store.putFindings(scanId, findings);
  return { store, scanId };
}

describe("report model", () => {
  it("counts findings by severity", () => {
    const { store, scanId } = seeded();
    const model = buildReport(store, scanId, { generatedAt: AT });
    expect(model.bySeverity.critical).toBe(1);
    expect(model.bySeverity.medium).toBe(2);
    store.close();
  });

  it("counts exposed files, not findings", () => {
    const { store, scanId } = seeded();
    const model = buildReport(store, scanId, { generatedAt: AT });
    expect(model.findingsTotal).toBe(3);
    expect(model.filesExposed).toBe(2);
    store.close();
  });

  it("tallies an outside domain once per file, not once per grant", () => {
    const { store, scanId } = seeded();
    const model = buildReport(store, scanId, { generatedAt: AT });
    expect(model.topExternalDomains).toEqual([{ domain: "agency.example.net", files: 2 }]);
    store.close();
  });

  it("records how the scan was run and whether it finished", () => {
    const { store, scanId } = seeded();
    store.finishScan(scanId, AT);
    const model = buildReport(store, scanId, { generatedAt: AT });
    expect(model.mode).toBe("domain");
    expect(model.interrupted).toBe(false);
    store.close();
  });

  it("treats an unfinished scan as partial coverage", () => {
    const { store, scanId } = seeded();
    const model = buildReport(store, scanId, { generatedAt: AT });
    expect(model.interrupted).toBe(true);
    expect(model.coverage.partial).toBe(true);
    store.close();
  });

  it("says in the report when a scan was interrupted", () => {
    const { store, scanId } = seeded();
    const html = renderHtml(buildReport(store, scanId, { generatedAt: AT }));
    expect(html).toContain("interrupted and never finished");
    store.close();
  });

  it("marks coverage partial when a user was skipped", () => {
    const { store, scanId } = seeded();
    const model = buildReport(store, scanId, { generatedAt: AT });
    expect(model.coverage.partial).toBe(true);
    expect(model.coverage.usersSkipped).toBe(1);
    store.close();
  });

  it("caps the table rows without changing the totals", () => {
    const { store, scanId } = seeded();
    const model = buildReport(store, scanId, { generatedAt: AT, maxRows: 1 });
    expect(model.rows).toHaveLength(1);
    expect(model.findingsTotal).toBe(3);
    store.close();
  });

  it("redacts file names and drops links when asked", () => {
    const { store, scanId } = seeded();
    const model = buildReport(store, scanId, { generatedAt: AT, redact: true });
    expect(model.rows[0]?.fileName).not.toContain("Salary");
    expect(model.rows[0]?.link).toBeNull();
    store.close();
  });

  it("redacts the same name to the same token, so grouping still works", () => {
    expect(redactName("Salary review 2026")).toBe(redactName("Salary review 2026"));
    expect(redactName("Salary review 2026")).not.toBe(redactName("Something else"));
  });

  it("reads the outside domain from the right part of a finding", () => {
    expect(
      externalDomainOf({
        fileId: "f",
        category: "external-domain",
        severity: "medium",
        grantee: "Agency.Example.Net",
        writable: false,
        reason: "",
      }),
    ).toBe("agency.example.net");
    expect(
      externalDomainOf({
        fileId: "f",
        category: "public-link",
        severity: "high",
        writable: false,
        reason: "",
      }),
    ).toBeNull();
  });
});

describe("csv", () => {
  it("quotes fields containing commas, quotes and newlines", () => {
    expect(csvField('a "quoted", thing')).toBe('"a ""quoted"", thing"');
    expect(csvField("two\nlines")).toBe('"two\nlines"');
    expect(csvField(null)).toBe("");
  });

  it("defuses a file name that a spreadsheet would run as a formula", () => {
    // File names come from the company's own Drive, so this is untrusted input.
    expect(csvField("=HYPERLINK(\"http://evil.example.net\")")).toBe(
      "\"'=HYPERLINK(\"\"http://evil.example.net\"\")\"",
    );
    expect(csvField("+1234")).toBe("'+1234");
    expect(csvField("@sum")).toBe("'@sum");
  });

  it("writes a header and one row per finding", () => {
    const { store, scanId } = seeded();
    const csv = renderCsv(buildReport(store, scanId, { generatedAt: AT }));
    const lines = csv.trimEnd().split("\n");
    expect(lines[0]).toContain("severity,category,file_name");
    expect(lines).toHaveLength(4);
    store.close();
  });
});

describe("html", () => {
  it("escapes markup in a file name", () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).not.toContain("<img");
  });

  it("does not render a file name as markup", () => {
    const store = new ScanStore(":memory:");
    const scanId = store.startScan("domain", ["example.com"]);
    store.putFiles(scanId, [
      {
        fileId: "f1",
        name: "<script>alert(1)</script>",
        mimeType: "text/plain",
        webViewLink: null,
        modifiedTime: null,
        owner: null,
        driveId: null,
        permissionsComplete: true,
      },
    ]);
    store.putFindings(scanId, [
      {
        fileId: "f1",
        category: "public-link",
        severity: "high",
        writable: false,
        reason: "anyone with the link",
      },
    ]);
    const html = renderHtml(buildReport(store, scanId, { generatedAt: AT }));
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
    store.close();
  });

  it("puts coverage before the headline number", () => {
    const { store, scanId } = seeded();
    const html = renderHtml(buildReport(store, scanId, { generatedAt: AT }));
    expect(html.indexOf("did not see everything")).toBeLessThan(html.indexOf('class="hero"'));
    store.close();
  });

  it("names every severity in words, never colour alone", () => {
    const { store, scanId } = seeded();
    const html = renderHtml(buildReport(store, scanId, { generatedAt: AT }));
    for (const word of ["Critical", "High", "Medium"]) expect(html).toContain(word);
    store.close();
  });

  it("states the tool's limits in the report itself", () => {
    const { store, scanId } = seeded();
    const html = renderHtml(buildReport(store, scanId, { generatedAt: AT }));
    expect(html).toContain("deleted accounts are not here");
    expect(html).toContain("Read-only");
    store.close();
  });

  it("needs no external resources", () => {
    const { store, scanId } = seeded();
    const html = renderHtml(buildReport(store, scanId, { generatedAt: AT }));
    expect(html).not.toMatch(/<(script|link)\b/);
    expect(html).not.toContain("http://");
    store.close();
  });

  it("says plainly when nothing was found", () => {
    const store = new ScanStore(":memory:");
    const scanId = store.startScan("me", ["example.com"]);
    const html = renderHtml(buildReport(store, scanId, { generatedAt: AT }));
    expect(html).toContain("No exposure found.");
    store.close();
  });
});
