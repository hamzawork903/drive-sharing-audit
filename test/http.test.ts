import { describe, expect, it } from "vitest";

import { ApiError, GoogleHttp } from "../src/google/http.js";
import { ExhaustedError, QuotaBucket } from "../src/google/throttle.js";
import { FakeClock } from "./fakes/clock.js";
import { FakeFetch, fakeTokens } from "./fakes/http.js";

function client(fake: FakeFetch, clock = new FakeClock()) {
  return new GoogleHttp({
    tokens: fakeTokens,
    bucket: new QuotaBucket({ unitsPerMinute: 1_000_000, clock }),
    fetcher: fake.fetcher,
    clock,
    retry: { random: () => 1, baseDelayMs: 1_000 },
  });
}

describe("GoogleHttp", () => {
  it("sends the bearer token for the impersonated subject", async () => {
    const fake = new FakeFetch([{ body: { ok: true } }]);
    await client(fake).get({ url: "https://example.test/v1/thing", cost: 5, subject: "jo@example.com" });
    expect(fake.requests[0]?.subjectHeader).toBe("Bearer token-for-jo@example.com");
  });

  it("passes parameters through and drops undefined ones", async () => {
    const fake = new FakeFetch([{ body: {} }]);
    await client(fake).get({
      url: "https://example.test/v1/thing",
      cost: 5,
      params: { pageSize: 1000, useDomainAdminAccess: true, missing: undefined },
    });
    expect(fake.params()).toEqual({ pageSize: "1000", useDomainAdminAccess: "true" });
  });

  it("retries a 403 that means rate limiting", async () => {
    const fake = new FakeFetch([
      { status: 403, body: { error: { errors: [{ reason: "userRateLimitExceeded" }] } } },
      { body: { ok: true } },
    ]);
    await expect(
      client(fake).get<{ ok: boolean }>({ url: "https://example.test/v1/thing", cost: 5 }),
    ).resolves.toEqual({ ok: true });
    expect(fake.requests).toHaveLength(2);
  });

  it("does not retry a 403 that means no access", async () => {
    const fake = new FakeFetch([
      {
        status: 403,
        body: { error: { errors: [{ reason: "insufficientFilePermissions" }], message: "nope" } },
      },
    ]);
    await expect(
      client(fake).get({ url: "https://example.test/v1/thing", cost: 5 }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(fake.requests).toHaveLength(1);
  });

  it("gives up after repeated 429s", async () => {
    const replies = Array.from({ length: 5 }, () => ({ status: 429, body: {} }));
    const fake = new FakeFetch(replies);
    await expect(
      client(fake).get({ url: "https://example.test/v1/thing", cost: 5 }),
    ).rejects.toBeInstanceOf(ExhaustedError);
  });

  it("surfaces the API's own message on a fatal error", async () => {
    const fake = new FakeFetch([
      { status: 404, body: { error: { message: "File not found", errors: [{ reason: "notFound" }] } } },
    ]);
    await expect(
      client(fake).get({ url: "https://example.test/v1/thing", cost: 5 }),
    ).rejects.toThrow("File not found");
  });

  it("spends quota units for every call", async () => {
    const clock = new FakeClock();
    const bucket = new QuotaBucket({ unitsPerMinute: 1_000, clock });
    const fake = new FakeFetch([{ body: {} }, { body: {} }]);
    const http = new GoogleHttp({ tokens: fakeTokens, bucket, fetcher: fake.fetcher, clock });
    await http.get({ url: "https://example.test/a", cost: 100 });
    await http.get({ url: "https://example.test/b", cost: 100 });
    expect(bucket.available).toBeCloseTo(800, 5);
  });
});

describe("pagination", () => {
  it("follows page tokens and reports the token that produced each page", async () => {
    const fake = new FakeFetch([
      { body: { items: ["a"], nextPageToken: "p2" } },
      { body: { items: ["b"], nextPageToken: "p3" } },
      { body: { items: ["c"] } },
    ]);
    interface Page {
      items?: string[];
      nextPageToken?: string;
    }
    const pages = client(fake).paginate<Page, string>(
      { url: "https://example.test/v1/list", cost: 100 },
      (page) => ({ items: page.items ?? [], nextPageToken: page.nextPageToken }),
    );

    const seen: { items: readonly string[]; token: string | undefined }[] = [];
    for await (const page of pages) seen.push({ items: page.items, token: page.pageToken });

    expect(seen).toEqual([
      { items: ["a"], token: undefined },
      { items: ["b"], token: "p2" },
      { items: ["c"], token: "p3" },
    ]);
  });

  it("starts from a saved token when resuming", async () => {
    const fake = new FakeFetch([{ body: { items: ["c"] } }]);
    interface Page {
      items?: string[];
      nextPageToken?: string;
    }
    const pages = client(fake).paginate<Page, string>(
      { url: "https://example.test/v1/list", cost: 100 },
      (page) => ({ items: page.items ?? [], nextPageToken: page.nextPageToken }),
      "saved-token",
    );
    for await (const _page of pages) void _page;
    expect(fake.params()["pageToken"]).toBe("saved-token");
  });

  it("passes on Drive's own warning that a search was incomplete", async () => {
    const fake = new FakeFetch([{ body: { items: ["a"], incompleteSearch: true } }]);
    interface Page {
      items?: string[];
      incompleteSearch?: boolean;
    }
    const pages = client(fake).paginate<Page, string>(
      { url: "https://example.test/v1/list", cost: 100 },
      (page) => ({ items: page.items ?? [], incompleteSearch: page.incompleteSearch }),
    );
    for await (const page of pages) expect(page.incompleteSearch).toBe(true);
  });
});
