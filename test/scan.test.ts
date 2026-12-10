import { describe, expect, it } from "vitest";

import { Scanner } from "../src/core/scan.js";
import { ScanStore } from "../src/store/db.js";
import { FakeDriveApi } from "./fakes/api.js";
import type { FakeTenant } from "./fakes/api.js";
import { NOW, OUTSIDE, TENANT, anyonePermission, file, userPermission } from "./fixtures/synthetic.js";

const active = (email: string) => ({ email, suspended: false, archived: false, deleted: false });
const now = () => NOW;

function run(tenant: FakeTenant) {
  const api = new FakeDriveApi(tenant);
  const store = new ScanStore(":memory:");
  const scanner = new Scanner(api, store, now);
  return { api, store, scanner };
}

const baseTenant: FakeTenant = {
  domains: [TENANT],
  users: [active(`jo@${TENANT}`)],
  ownedFiles: {},
};

describe("domain scan", () => {
  it("records the tenant's domains so outsiders can be told apart", async () => {
    const { scanner, store } = run(baseTenant);
    const result = await scanner.run({ mode: "domain" });
    expect(store.tenantDomains(result.scanId)).toEqual([TENANT]);
  });

  it("finds exposure in a user's own files", async () => {
    const { scanner, store } = run({
      ...baseTenant,
      ownedFiles: {
        [`jo@${TENANT}`]: [
          file({ id: "f1", permissions: [anyonePermission("reader", true)] }),
          file({ id: "f2", permissions: [userPermission(`x@${OUTSIDE}`)] }),
        ],
      },
    });
    const result = await scanner.run({ mode: "domain" });
    expect(result.files).toBe(2);
    expect(store.listFindings(result.scanId).map((f) => f.category)).toEqual([
      "public-discoverable",
      "external-user",
    ]);
  });

  it("pages through a long listing", async () => {
    const files = Array.from({ length: 5 }, (_unused, i) =>
      file({ id: `f${String(i)}`, permissions: [anyonePermission()] }),
    );
    const { scanner } = run({ ...baseTenant, ownedFiles: { [`jo@${TENANT}`]: files } });
    const result = await scanner.run({ mode: "domain" });
    expect(result.files).toBe(5);
  });

  it("counts a file once even when several users can see it", async () => {
    // Both users' listings are restricted to files they own, so the same file
    // can only arrive once. This guards the query that makes that true.
    const shared = file({ id: "shared-1", permissions: [anyonePermission()] });
    const { scanner } = run({
      domains: [TENANT],
      users: [active(`jo@${TENANT}`), active(`kit@${TENANT}`)],
      ownedFiles: { [`jo@${TENANT}`]: [shared], [`kit@${TENANT}`]: [] },
    });
    const result = await scanner.run({ mode: "domain" });
    expect(result.files).toBe(1);
  });
});

describe("users who cannot be scanned", () => {
  it("skips a suspended account instead of failing, and says why", async () => {
    const { scanner, store } = run({
      domains: [TENANT],
      users: [active(`jo@${TENANT}`), { email: `dana@${TENANT}`, suspended: true, archived: false, deleted: false }],
      ownedFiles: { [`jo@${TENANT}`]: [] },
    });
    const result = await scanner.run({ mode: "domain" });
    expect(result.usersSkipped).toBe(1);
    const note = store.listNotes(result.scanId).find((n) => n.subject === `dana@${TENANT}`);
    expect(note?.detail).toContain("suspended");
  });

  it("never tries to impersonate a suspended account", async () => {
    const { scanner, api } = run({
      domains: [TENANT],
      users: [{ email: `dana@${TENANT}`, suspended: true, archived: false, deleted: false }],
      ownedFiles: {},
    });
    await scanner.run({ mode: "domain" });
    expect(api.calls).not.toContain(`listOwnedFiles:dana@${TENANT}`);
  });

  it("carries on when one user's listing fails, and records the failure", async () => {
    const { scanner, store } = run({
      domains: [TENANT],
      users: [active(`jo@${TENANT}`), active(`kit@${TENANT}`)],
      ownedFiles: {
        [`jo@${TENANT}`]: [file({ id: "f1", permissions: [anyonePermission()] })],
        [`kit@${TENANT}`]: [],
      },
      failingUsers: [`kit@${TENANT}`],
    });
    const result = await scanner.run({ mode: "domain" });
    expect(result.usersScanned).toBe(1);
    expect(result.files).toBe(1);
    expect(store.listNotes(result.scanId).some((n) => n.kind === "user-failed")).toBe(true);
  });

  it("flags access still held by someone who has left", async () => {
    const { scanner, store } = run({
      domains: [TENANT],
      users: [
        active(`jo@${TENANT}`),
        { email: `dana@${TENANT}`, suspended: true, archived: false, deleted: false },
      ],
      ownedFiles: {
        [`jo@${TENANT}`]: [file({ id: "f1", permissions: [userPermission(`dana@${TENANT}`)] })],
      },
    });
    const result = await scanner.run({ mode: "domain" });
    expect(store.listFindings(result.scanId)[0]?.category).toBe("departed-access");
  });
});

describe("incomplete coverage", () => {
  it("fetches permissions separately when the listing did not include them", async () => {
    const { scanner, store, api } = run({
      ...baseTenant,
      ownedFiles: {
        [`jo@${TENANT}`]: [file({ id: "f1", permissions: [], permissionsComplete: false })],
      },
      filePermissions: { f1: [anyonePermission("writer")] },
    });
    const result = await scanner.run({ mode: "domain" });
    expect(api.calls).toContain("listFilePermissions:f1");
    expect(store.listFindings(result.scanId)[0]?.severity).toBe("critical");
  });

  it("records a file as degraded rather than clean when permissions cannot be read", async () => {
    const { scanner, store } = run({
      ...baseTenant,
      ownedFiles: {
        [`jo@${TENANT}`]: [file({ id: "f1", permissions: [], permissionsComplete: false })],
      },
    });
    const result = await scanner.run({ mode: "domain" });
    expect(store.listNotes(result.scanId).some((n) => n.kind === "permissions-degraded")).toBe(true);
    expect(store.file(result.scanId, "f1")?.permissionsComplete).toBe(false);
  });

  it("passes on Drive's warning that a search was incomplete", async () => {
    const { scanner, store } = run({
      ...baseTenant,
      ownedFiles: { [`jo@${TENANT}`]: [file({ id: "f1" })] },
      incompleteFor: [`jo@${TENANT}`],
    });
    const result = await scanner.run({ mode: "domain" });
    expect(store.listNotes(result.scanId).some((n) => n.kind === "incomplete-search")).toBe(true);
  });
});

describe("shared drives", () => {
  const tenant: FakeTenant = {
    domains: [TENANT],
    users: [active(`jo@${TENANT}`)],
    ownedFiles: { [`jo@${TENANT}`]: [] },
    drives: [
      { id: "d1", name: "Marketing" },
      { id: "d2", name: "Legal" },
    ],
    driveMembers: {
      d1: [userPermission(`agency@${OUTSIDE}`, "fileOrganizer")],
      d2: [userPermission(`jo@${TENANT}`, "organizer")],
    },
    driveFiles: { d1: [file({ id: "sd1", driveId: "d1", ownerEmails: [] })] },
    unreachableDrives: ["d2"],
  };

  it("reports an outside member of a drive", async () => {
    const { scanner, store } = run(tenant);
    const result = await scanner.run({ mode: "domain" });
    const finding = store.listFindings(result.scanId).find((f) => f.fileId === "d1");
    expect(finding?.category).toBe("external-user");
  });

  it("still lists members of a drive whose files it cannot read", async () => {
    const { scanner, api } = run(tenant);
    await scanner.run({ mode: "domain" });
    expect(api.calls).toContain("listDrivePermissions:d2");
  });

  it("says how many drives were reached at file level", async () => {
    const { scanner, store } = run(tenant);
    const result = await scanner.run({ mode: "domain" });
    expect(result.drivesTotal).toBe(2);
    expect(result.drivesFileLevel).toBe(1);
    expect(store.listNotes(result.scanId).some((n) => n.kind === "drive-members-only")).toBe(true);
  });
});

describe("resume", () => {
  it("picks up where an interrupted scan stopped", async () => {
    const files = Array.from({ length: 6 }, (_unused, i) =>
      file({ id: `f${String(i)}`, permissions: [anyonePermission()] }),
    );
    const tenant: FakeTenant = {
      domains: [TENANT],
      users: [active(`jo@${TENANT}`)],
      ownedFiles: { [`jo@${TENANT}`]: files },
    };

    const api = new FakeDriveApi(tenant);
    const store = new ScanStore(":memory:");
    const scanId = store.startScan("domain", [TENANT]);
    store.putUsers(scanId, [{ email: `jo@${TENANT}`, suspended: false, archived: false, deleted: false }]);
    // Pretend the previous run stopped after the first two pages.
    store.saveCursor(scanId, "my-drive", `jo@${TENANT}`, "4");

    const result = await new Scanner(api, store, now).run({ mode: "domain", resumeScanId: scanId });
    expect(result.files).toBe(2);
    expect(store.latestUnfinishedScan()).toBeNull();
  });

  it("does not rescan a user already marked done", async () => {
    const api = new FakeDriveApi(baseTenant);
    const store = new ScanStore(":memory:");
    const scanId = store.startScan("domain", [TENANT]);
    store.putUsers(scanId, [{ email: `jo@${TENANT}`, suspended: false, archived: false, deleted: false }]);
    store.setUserState(scanId, `jo@${TENANT}`, "done");

    await new Scanner(api, store, now).run({ mode: "domain", resumeScanId: scanId });
    expect(api.calls).not.toContain(`listOwnedFiles:jo@${TENANT}`);
  });
});

describe("me mode", () => {
  it("scans one account without touching the directory", async () => {
    const { scanner, api, store } = run({
      domains: [],
      users: [],
      ownedFiles: {
        [`jo@${TENANT}`]: [file({ id: "f1", permissions: [anyonePermission("reader", true)] })],
      },
    });
    const result = await scanner.run({ mode: "me", subject: `jo@${TENANT}` });
    expect(api.calls).not.toContain("listUsers");
    expect(store.tenantDomains(result.scanId)).toEqual([TENANT]);
    expect(store.listFindings(result.scanId)[0]?.category).toBe("public-discoverable");
  });

  it("treats the signed-in user's own domain as internal", async () => {
    const { scanner, store } = run({
      domains: [],
      users: [],
      ownedFiles: {
        [`jo@${TENANT}`]: [file({ id: "f1", permissions: [userPermission(`kit@${TENANT}`)] })],
      },
    });
    const result = await scanner.run({ mode: "me", subject: `jo@${TENANT}` });
    expect(store.listFindings(result.scanId)).toHaveLength(0);
  });

  it("refuses to start without knowing whose Drive to scan", async () => {
    const { scanner } = run(baseTenant);
    await expect(scanner.run({ mode: "me" })).rejects.toThrow("signed-in account");
  });
});
