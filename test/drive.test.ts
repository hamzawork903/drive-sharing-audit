import { describe, expect, it } from "vitest";

import { RestDriveApi, toFileRecord, toPermission } from "../src/google/drive.js";
import { GoogleHttp } from "../src/google/http.js";
import { QuotaBucket } from "../src/google/throttle.js";
import { FakeClock } from "./fakes/clock.js";
import { FakeFetch, fakeTokens } from "./fakes/http.js";

function api(fake: FakeFetch, options: { admin?: string } = {}) {
  const clock = new FakeClock();
  const http = new GoogleHttp({
    tokens: fakeTokens,
    bucket: new QuotaBucket({ unitsPerMinute: 1_000_000, clock }),
    fetcher: fake.fetcher,
    clock,
  });
  return new RestDriveApi({ http, ...(options.admin ? { adminSubject: options.admin } : {}) });
}

describe("field masks", () => {
  // A mask missing a field does not fail: it silently under-reports. These
  // tests exist so that cannot happen unnoticed.
  it("asks for every field the classifier depends on", async () => {
    const fake = new FakeFetch([{ body: { files: [] } }]);
    for await (const _page of api(fake).listOwnedFiles("jo@example.com")) void _page;
    const fields = fake.params()["fields"] ?? "";
    for (const required of [
      "allowFileDiscovery",
      "deleted",
      "expirationTime",
      "permissionDetails",
      "hasAugmentedPermissions",
      "driveId",
      "owners",
      "incompleteSearch",
    ]) {
      expect(fields).toContain(required);
    }
  });

  it("asks for the published view, which is otherwise invisible", async () => {
    const fake = new FakeFetch([{ body: { files: [] } }]);
    for await (const _page of api(fake).listOwnedFiles("jo@example.com")) void _page;
    expect(fake.params()["includePermissionsForView"]).toBe("published");
  });
});

describe("listOwnedFiles", () => {
  it("asks only for files the user owns, so nothing is counted twice", async () => {
    const fake = new FakeFetch([{ body: { files: [] } }]);
    for await (const _page of api(fake).listOwnedFiles("jo@example.com")) void _page;
    expect(fake.params()["q"]).toBe("'me' in owners and trashed = false");
  });

  it("impersonates the user whose files are being listed", async () => {
    const fake = new FakeFetch([{ body: { files: [] } }]);
    for await (const _page of api(fake).listOwnedFiles("jo@example.com")) void _page;
    expect(fake.requests[0]?.subjectHeader).toBe("Bearer token-for-jo@example.com");
  });
});

describe("shared drives", () => {
  it("reads drives as a domain administrator when an admin is configured", async () => {
    const fake = new FakeFetch([{ body: { drives: [] } }]);
    for await (const _batch of api(fake, { admin: "admin@example.com" }).listSharedDrives()) {
      void _batch;
    }
    expect(fake.params()["useDomainAdminAccess"]).toBe("true");
  });

  it("does not claim domain admin access in me mode", async () => {
    const fake = new FakeFetch([{ body: { drives: [] } }]);
    for await (const _batch of api(fake).listSharedDrives()) void _batch;
    expect(fake.params()["useDomainAdminAccess"]).toBe("false");
  });

  it("reads drive membership with the admin's own credentials", async () => {
    const fake = new FakeFetch([{ body: { permissions: [] } }]);
    await api(fake, { admin: "admin@example.com" }).listDrivePermissions("drive-1");
    expect(fake.requests[0]?.subjectHeader).toBe("Bearer token-for-admin@example.com");
    expect(fake.params()["useDomainAdminAccess"]).toBe("true");
  });
});

describe("directory", () => {
  it("lists users twice, because deleted accounts appear only in the second pass", async () => {
    const fake = new FakeFetch([
      { body: { users: [{ primaryEmail: "jo@example.com" }] } },
      { body: { users: [{ primaryEmail: "gone@example.com", deletionTime: "2026-01-01T00:00:00Z" }] } },
    ]);
    const seen: string[] = [];
    for await (const batch of api(fake, { admin: "admin@example.com" }).listUsers()) {
      for (const user of batch) seen.push(`${user.email}:${String(user.deleted)}`);
    }
    expect(seen).toEqual(["jo@example.com:false", "gone@example.com:true"]);
    expect(fake.params(0)["showDeleted"]).toBe("false");
    expect(fake.params(1)["showDeleted"]).toBe("true");
  });

  it("lowercases addresses so domain matching cannot miss", async () => {
    const fake = new FakeFetch([
      { body: { users: [{ primaryEmail: "JO@Example.COM" }] } },
      { body: { users: [] } },
    ]);
    const seen: string[] = [];
    for await (const batch of api(fake, { admin: "a@example.com" }).listUsers()) {
      for (const user of batch) seen.push(user.email);
    }
    expect(seen).toEqual(["jo@example.com"]);
  });
});

describe("mapping", () => {
  it("drops a permission with no id, type or role rather than inventing one", () => {
    expect(toPermission({ type: "anyone" })).toBeNull();
    expect(toPermission({ id: "p1", type: "anyone", role: "reader" })).not.toBeNull();
  });

  it("keeps allowFileDiscovery absent when Google did not send it", () => {
    const mapped = toPermission({ id: "p1", type: "anyone", role: "reader" });
    expect(mapped?.allowFileDiscovery).toBeUndefined();
  });

  it("marks a My Drive file with inlined permissions as complete", () => {
    const file = toFileRecord({
      id: "f1",
      owners: [{ emailAddress: "jo@example.com" }],
      shared: true,
      permissions: [{ id: "p1", type: "anyone", role: "reader" }],
    });
    expect(file?.permissionsComplete).toBe(true);
    expect(file?.permissions).toHaveLength(1);
  });

  it("marks a shared file with no permission list as incomplete, not as clean", () => {
    const file = toFileRecord({ id: "f1", owners: [{ emailAddress: "jo@example.com" }], shared: true });
    expect(file?.permissionsComplete).toBe(false);
  });

  it("treats an unshared file with no permission list as complete", () => {
    const file = toFileRecord({ id: "f1", owners: [{ emailAddress: "jo@example.com" }], shared: false });
    expect(file?.permissionsComplete).toBe(true);
  });

  it("needs a second call for a shared drive file with permissions of its own", () => {
    const file = toFileRecord({ id: "f1", driveId: "d1", hasAugmentedPermissions: true });
    expect(file?.permissionsComplete).toBe(false);
  });

  it("needs no second call for a shared drive file that only inherits", () => {
    const file = toFileRecord({ id: "f1", driveId: "d1", hasAugmentedPermissions: false });
    expect(file?.permissionsComplete).toBe(true);
  });

  it("maps inherited permission details", () => {
    const mapped = toPermission({
      id: "p1",
      type: "user",
      role: "writer",
      emailAddress: "jo@example.com",
      permissionDetails: [{ inherited: true, inheritedFrom: "d1", permissionType: "member" }],
    });
    expect(mapped?.permissionDetails?.[0]).toEqual({
      inherited: true,
      inheritedFrom: "d1",
      role: "writer",
      permissionType: "member",
    });
  });

  it("gives a file with no name a placeholder rather than failing", () => {
    expect(toFileRecord({ id: "f1" })?.name).toBe("(untitled)");
    expect(toFileRecord({})).toBeNull();
  });
});
