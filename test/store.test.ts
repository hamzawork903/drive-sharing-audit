import { describe, expect, it } from "vitest";

import { ScanStore } from "../src/store/db.js";
import type { Finding } from "../src/core/types.js";

function store(): ScanStore {
  return new ScanStore(":memory:");
}

const finding = (over: Partial<Finding> = {}): Finding => ({
  fileId: "f1",
  category: "public-link",
  severity: "high",
  permissionId: "p1",
  grantee: "anyone",
  role: "reader",
  writable: false,
  reason: "anyone with the link can open this",
  ...over,
});

describe("scans", () => {
  it("records a scan and its tenant domains", () => {
    const db = store();
    const id = db.startScan("domain", ["example.com", "example.org"]);
    expect(db.tenantDomains(id)).toEqual(["example.com", "example.org"]);
    db.close();
  });

  it("offers an unfinished scan for resuming, and stops once it finishes", () => {
    const db = store();
    const id = db.startScan("domain", ["example.com"]);
    expect(db.latestUnfinishedScan()?.id).toBe(id);
    db.finishScan(id);
    expect(db.latestUnfinishedScan()).toBeNull();
    db.close();
  });
});

describe("users", () => {
  it("stores users and separates those who have left", () => {
    const db = store();
    const id = db.startScan("domain", ["example.com"]);
    db.putUsers(id, [
      { email: "jo@example.com", suspended: false, archived: false, deleted: false },
      { email: "dana@example.com", suspended: true, archived: false, deleted: false },
      { email: "sam@example.com", suspended: false, archived: false, deleted: true },
    ]);
    const departed = db.departed(id);
    expect([...departed.suspended]).toEqual(["dana@example.com"]);
    expect([...departed.deleted]).toEqual(["sam@example.com"]);
    db.close();
  });

  it("does not lose a deletion when the same user is seen twice", () => {
    const db = store();
    const id = db.startScan("domain", ["example.com"]);
    db.putUsers(id, [{ email: "sam@example.com", suspended: false, archived: false, deleted: true }]);
    db.putUsers(id, [{ email: "sam@example.com", suspended: false, archived: false, deleted: false }]);
    expect([...db.departed(id).deleted]).toEqual(["sam@example.com"]);
    db.close();
  });

  it("tracks per-user state so a resumed scan skips finished users", () => {
    const db = store();
    const id = db.startScan("domain", ["example.com"]);
    db.putUsers(id, [
      { email: "jo@example.com", suspended: false, archived: false, deleted: false },
      { email: "kit@example.com", suspended: false, archived: false, deleted: false },
    ]);
    db.setUserState(id, "jo@example.com", "done");
    expect(db.listUsers(id, "pending").map((u) => u.email)).toEqual(["kit@example.com"]);
    db.close();
  });
});

describe("cursors", () => {
  it("remembers where a listing had got to", () => {
    const db = store();
    const id = db.startScan("domain", ["example.com"]);
    db.saveCursor(id, "my-drive", "jo@example.com", "page-2");
    expect(db.cursor(id, "my-drive", "jo@example.com")).toBe("page-2");
    db.close();
  });

  it("clears the cursor when a listing finishes", () => {
    const db = store();
    const id = db.startScan("domain", ["example.com"]);
    db.saveCursor(id, "my-drive", "jo@example.com", "page-2");
    db.saveCursor(id, "my-drive", "jo@example.com", undefined);
    expect(db.cursor(id, "my-drive", "jo@example.com")).toBeUndefined();
    db.close();
  });
});

describe("findings", () => {
  it("stores findings and returns them worst first", () => {
    const db = store();
    const id = db.startScan("domain", ["example.com"]);
    db.putFindings(id, [
      finding({ severity: "medium", category: "external-user", grantee: "a@other.example.net" }),
      finding({ severity: "critical", category: "public-discoverable", grantee: "anyone" }),
    ]);
    expect(db.listFindings(id).map((f) => f.severity)).toEqual(["critical", "medium"]);
    db.close();
  });

  it("does not duplicate a finding seen twice", () => {
    const db = store();
    const id = db.startScan("domain", ["example.com"]);
    db.putFindings(id, [finding()]);
    db.putFindings(id, [finding()]);
    expect(db.listFindings(id)).toHaveLength(1);
    db.close();
  });

  it("keeps findings from different scans apart", () => {
    const db = store();
    const first = db.startScan("domain", ["example.com"]);
    const second = db.startScan("domain", ["example.com"]);
    db.putFindings(first, [finding()]);
    expect(db.listFindings(second)).toHaveLength(0);
    db.close();
  });
});

describe("files and drives", () => {
  it("counts a file once however often it is seen", () => {
    const db = store();
    const id = db.startScan("domain", ["example.com"]);
    const row = {
      fileId: "f1",
      name: "Notes",
      mimeType: "application/vnd.google-apps.document",
      webViewLink: null,
      modifiedTime: null,
      owner: "jo@example.com",
      driveId: null,
      permissionsComplete: true,
    };
    db.putFiles(id, [row]);
    db.putFiles(id, [row]);
    expect(db.countFiles(id)).toBe(1);
    db.close();
  });

  it("remembers which drives were reached at file level", () => {
    const db = store();
    const id = db.startScan("domain", ["example.com"]);
    db.putDrive(id, { driveId: "d1", name: "Marketing", fileLevelScanned: false });
    db.putDrive(id, { driveId: "d1", name: "Marketing", fileLevelScanned: true });
    db.putDrive(id, { driveId: "d2", name: "Legal", fileLevelScanned: false });
    expect(db.listDrives(id).map((d) => d.fileLevelScanned)).toEqual([false, true]);
    db.close();
  });

  it("never downgrades a drive that was already scanned at file level", () => {
    const db = store();
    const id = db.startScan("domain", ["example.com"]);
    db.putDrive(id, { driveId: "d1", name: "Marketing", fileLevelScanned: true });
    db.putDrive(id, { driveId: "d1", name: "Marketing", fileLevelScanned: false });
    expect(db.listDrives(id)[0]?.fileLevelScanned).toBe(true);
    db.close();
  });
});

describe("coverage notes", () => {
  it("records what could not be read", () => {
    const db = store();
    const id = db.startScan("domain", ["example.com"]);
    db.addNote(id, "user-skipped", "dana@example.com", "account suspended");
    db.addNote(id, "incomplete-search", "jo@example.com");
    expect(db.listNotes(id).map((n) => n.kind)).toEqual(["incomplete-search", "user-skipped"]);
    db.close();
  });
});
