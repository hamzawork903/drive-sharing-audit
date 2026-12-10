import { describe, expect, it } from "vitest";

import { hintFor, renderChecks, runDoctor } from "../src/cli/doctor.js";
import type { CheckResult } from "../src/cli/doctor.js";
import { ApiError } from "../src/google/http.js";
import { ExhaustedError } from "../src/google/throttle.js";
import { FakeDriveApi } from "./fakes/api.js";
import type { FakeTenant } from "./fakes/api.js";
import { TENANT, file, userPermission, OUTSIDE } from "./fixtures/synthetic.js";

const ADMIN = `admin@${TENANT}`;

const healthy: FakeTenant = {
  domains: [TENANT],
  users: [
    { email: ADMIN, suspended: false, archived: false, deleted: false },
    { email: `dana@${TENANT}`, suspended: true, archived: false, deleted: false },
  ],
  ownedFiles: { [ADMIN]: [file({ id: "f1" }), file({ id: "f2" })] },
  drives: [{ id: "d1", name: "Marketing" }],
  driveMembers: { d1: [userPermission(`agency@${OUTSIDE}`)] },
};

function states(results: readonly CheckResult[]): string[] {
  return results.map((r) => r.state);
}

describe("doctor", () => {
  it("passes every check against a healthy tenant", async () => {
    const results = await runDoctor(new FakeDriveApi(healthy), { mode: "domain", subject: ADMIN });
    expect(states(results)).toEqual(["ok", "ok", "ok", "ok", "ok"]);
  });

  it("counts departed accounts, which is what the scan will skip", async () => {
    const results = await runDoctor(new FakeDriveApi(healthy), { mode: "domain", subject: ADMIN });
    expect(results[1]?.detail).toContain("1 suspended or gone");
  });

  it("skips the directory checks in me mode rather than failing them", async () => {
    const results = await runDoctor(new FakeDriveApi(healthy), { mode: "me", subject: ADMIN });
    expect(states(results).slice(0, 2)).toEqual(["skipped", "skipped"]);
  });

  it("keeps going after a failure, so you learn what else is broken", async () => {
    const api = new FakeDriveApi({ ...healthy, failingUsers: [ADMIN] });
    const results = await runDoctor(api, { mode: "domain", subject: ADMIN });
    expect(states(results)).toEqual(["ok", "ok", "ok", "ok", "failed"]);
  });

  it("attaches a hint to a failure", async () => {
    const api = new FakeDriveApi({ ...healthy, failingUsers: [ADMIN] });
    const results = await runDoctor(api, { mode: "domain", subject: ADMIN });
    expect(results[4]?.hint).toContain("super-admin");
  });

  it("does not treat a tenant with no shared drives as broken", async () => {
    const api = new FakeDriveApi({ ...healthy, drives: [] });
    const results = await runDoctor(api, { mode: "domain", subject: ADMIN });
    expect(results[2]?.state).toBe("ok");
    expect(results[3]?.state).toBe("skipped");
  });
});

describe("hints", () => {
  it("maps the delegation failure to the Admin console step", () => {
    expect(hintFor(new Error("unauthorized_client: not authorized"))).toContain(
      "Domain-wide delegation",
    );
  });

  it("maps a rejected subject to the --admin flag", () => {
    expect(hintFor(new Error("invalid_grant: account not found"))).toContain("--admin");
  });

  it("maps a disabled API to the right console page", () => {
    expect(hintFor(new ApiError(403, "accessNotConfigured", "has not been used"))).toContain(
      "Admin SDK API",
    );
  });

  it("maps repeated rate limiting to the concurrency flag", () => {
    expect(hintFor(new ExhaustedError(5, 429, "rate limited"))).toContain("--concurrency");
  });

  it("offers no hint when it has nothing useful to say", () => {
    expect(hintFor(new Error("something unexpected"))).toBeUndefined();
  });
});

describe("rendering", () => {
  it("says plainly when everything works", () => {
    const text = renderChecks([{ name: "A", state: "ok", detail: "fine" }]);
    expect(text).toContain("Everything the scanner needs is reachable.");
  });

  it("counts failures and warns the scan would be incomplete", () => {
    const text = renderChecks([
      { name: "A", state: "ok", detail: "fine" },
      { name: "B", state: "failed", detail: "nope", hint: "do the thing" },
    ]);
    expect(text).toContain("1 check(s) failed");
    expect(text).toContain("do the thing");
  });
});
