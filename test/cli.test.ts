import { describe, expect, it } from "vitest";

import { parse, UsageError, validate } from "../src/cli/args.js";
import { ScanStore } from "../src/store/db.js";
import { assertReadOnly, isWriteScope, WriteScopeRefused } from "../src/auth/scopes.js";
import { browserCommand } from "../src/auth/oauth.js";

describe("argument parsing", () => {
  it("shows help when given nothing", () => {
    expect(parse([]).command).toBe("help");
  });

  it("reads a command and its options", () => {
    const options = parse(["domain", "--db", "/tmp/x.sqlite", "--redact", "--concurrency", "4"]);
    expect(options.command).toBe("domain");
    expect(options.dbPath).toBe("/tmp/x.sqlite");
    expect(options.redact).toBe(true);
    expect(options.concurrency).toBe(4);
  });

  it("falls back to environment variables for credentials", () => {
    const options = parse(["domain"], {
      DRIVE_AUDIT_SERVICE_ACCOUNT_KEY: "/keys/sa.json",
      DRIVE_AUDIT_ADMIN_SUBJECT: "admin@example.com",
    });
    expect(options.serviceAccountKey).toBe("/keys/sa.json");
    expect(options.adminSubject).toBe("admin@example.com");
  });

  it("prefers an explicit flag over the environment", () => {
    const options = parse(["domain", "--admin", "flag@example.com"], {
      DRIVE_AUDIT_ADMIN_SUBJECT: "env@example.com",
    });
    expect(options.adminSubject).toBe("flag@example.com");
  });

  it("rejects an unknown command rather than guessing", () => {
    expect(() => parse(["scanne"])).toThrow(UsageError);
  });

  it("rejects a nonsensical number", () => {
    expect(() => parse(["domain", "--concurrency", "0"])).toThrow(UsageError);
    expect(() => parse(["domain", "--max-rows", "abc"])).toThrow(UsageError);
  });

  it("asks for what domain mode cannot run without", () => {
    expect(() => validate(parse(["domain"]))).toThrow(/--key/);
    expect(() => validate(parse(["domain", "--key", "k.json"]))).toThrow(/--admin/);
  });

  it("asks for what me mode cannot run without", () => {
    expect(() => validate(parse(["me"]))).toThrow(/--client-id/);
  });

  it("needs no credentials to re-render a report", () => {
    expect(() => validate(parse(["report"]))).not.toThrow();
  });
  it("treats --version as version, not help", () => {
    // --version carries no positional, and no positional otherwise means
    // help, so the order of those two checks is the whole bug.
    expect(parse(["--version"], {}).command).toBe("version");
    expect(parse(["version"], {}).command).toBe("version");
    expect(parse([], {}).command).toBe("help");
    expect(parse(["--help"], {}).command).toBe("help");
  });

});

describe("read-only enforcement", () => {
  it("recognises the scopes that allow changes", () => {
    expect(isWriteScope("https://www.googleapis.com/auth/drive")).toBe(true);
    expect(isWriteScope("https://www.googleapis.com/auth/drive.file")).toBe(true);
    expect(isWriteScope("https://www.googleapis.com/auth/drive.metadata.readonly")).toBe(false);
    expect(isWriteScope("https://www.googleapis.com/auth/drive.readonly")).toBe(false);
  });

  it("refuses to start with a credential that could change something", () => {
    expect(() =>
      assertReadOnly([
        "https://www.googleapis.com/auth/drive.metadata.readonly",
        "https://www.googleapis.com/auth/drive",
      ]),
    ).toThrow(WriteScopeRefused);
  });

  it("allows the scopes this version actually uses", () => {
    expect(() =>
      assertReadOnly([
        "https://www.googleapis.com/auth/drive.metadata.readonly",
        "https://www.googleapis.com/auth/admin.directory.user.readonly",
      ]),
    ).not.toThrow();
  });
});

describe("reporting on a scan that is not there", () => {
  it("knows which scans exist", () => {
    const store = new ScanStore(":memory:");
    expect(store.latestScan()).toBeNull();
    const id = store.startScan("domain", ["example.com"]);
    store.finishScan(id);
    expect(store.scanExists(id)).toBe(true);
    expect(store.scanExists(id + 99)).toBe(false);
    // A finished scan is still the latest one, which is what a report wants.
    expect(store.latestScan()).toBe(id);
    expect(store.latestUnfinishedScan()).toBeNull();
    store.close();
  });
});

describe("opening the browser for sign-in", () => {
  const url =
    "https://accounts.google.com/o/oauth2/v2/auth?access_type=offline&prompt=consent&response_type=code&client_id=x";

  it("keeps the whole URL on Windows, where & would end the command", () => {
    // Found by running it: cmd.exe cut the URL at the first & and Google
    // answered "Required parameter is missing: response_type".
    const { command, args, verbatim } = browserCommand("win32", url);
    expect(command).toBe("cmd");
    expect(verbatim).toBe(true);
    expect(args.at(-1)).toBe(`"${url}"`);
    expect(args.join(" ")).toContain("response_type=code");
  });

  it("passes the URL straight through elsewhere", () => {
    expect(browserCommand("darwin", url)).toEqual({ command: "open", args: [url], verbatim: false });
    expect(browserCommand("linux", url)).toEqual({
      command: "xdg-open",
      args: [url],
      verbatim: false,
    });
  });
});
