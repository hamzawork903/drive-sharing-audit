/**
 * The HTTP layer for Google's REST APIs.
 *
 * Deliberately thin and dependency-free: the surface this tool needs is a
 * handful of GET endpoints, so it uses `fetch` directly rather than the full
 * client library. Authentication is behind an interface, which keeps the
 * fetch layer testable without credentials and lets `me` mode (user OAuth)
 * and `domain` mode (service account) share every line of it.
 */

import type { Clock, QuotaBucket, RetryOptions } from "./throttle.js";
import { RetryableError, withRetry } from "./throttle.js";

/** Supplies a bearer token, refreshing it when needed. */
export interface TokenSource {
  /** An access token valid for the given subject, if the source impersonates. */
  token(subject?: string): Promise<string>;
}

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export interface GoogleHttpOptions {
  readonly tokens: TokenSource;
  readonly bucket: QuotaBucket;
  readonly fetcher?: Fetcher;
  readonly clock?: Clock;
  readonly retry?: RetryOptions;
  /** Identifies this client in request logs. Carries no user information. */
  readonly userAgent?: string;
}

export interface GetRequest {
  readonly url: string;
  readonly params?: Readonly<Record<string, string | number | boolean | undefined>>;
  /** Quota units this call is expected to cost. */
  readonly cost: number;
  /** The user to impersonate, in domain mode. */
  readonly subject?: string;
}

/** A Google API error that is not worth retrying. */
export class ApiError extends Error {
  readonly status: number;
  readonly reason: string;

  constructor(status: number, reason: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.reason = reason;
  }
}

const RETRYABLE_403_REASONS = new Set([
  "userRateLimitExceeded",
  "rateLimitExceeded",
  "sharingRateLimitExceeded",
  "backendError",
  "internalError",
]);

interface GoogleErrorBody {
  error?: {
    message?: string;
    errors?: { reason?: string; message?: string }[];
    status?: string;
  };
}

function reasonOf(body: unknown): string {
  const parsed = body as GoogleErrorBody | null;
  return parsed?.error?.errors?.[0]?.reason ?? parsed?.error?.status ?? "unknown";
}

function messageOf(body: unknown, fallback: string): string {
  const parsed = body as GoogleErrorBody | null;
  return parsed?.error?.message ?? fallback;
}

function retryAfterMs(response: Response): number | undefined {
  const header = response.headers.get("retry-after");
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return seconds * 1_000;
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

export class GoogleHttp {
  readonly #tokens: TokenSource;
  readonly #bucket: QuotaBucket;
  readonly #fetch: Fetcher;
  readonly #retry: RetryOptions;
  readonly #userAgent: string;

  constructor(options: GoogleHttpOptions) {
    this.#tokens = options.tokens;
    this.#bucket = options.bucket;
    this.#fetch = options.fetcher ?? ((url, init) => fetch(url, init));
    this.#retry = { ...(options.clock ? { clock: options.clock } : {}), ...options.retry };
    this.#userAgent = options.userAgent ?? "drive-sharing-audit";
  }

  async get<T>(request: GetRequest): Promise<T> {
    const url = new URL(request.url);
    for (const [key, value] of Object.entries(request.params ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    return withRetry(async () => {
      await this.#bucket.take(request.cost);
      const token = await this.#tokens.token(request.subject);
      const response = await this.#fetch(url.toString(), {
        method: "GET",
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json",
          "user-agent": this.#userAgent,
        },
      });

      if (response.ok) return (await response.json()) as T;

      const body: unknown = await response.json().catch(() => null);
      const reason = reasonOf(body);
      const message = messageOf(body, `${String(response.status)} from ${url.pathname}`);

      const retryable =
        response.status === 429 ||
        response.status >= 500 ||
        (response.status === 403 && RETRYABLE_403_REASONS.has(reason));

      if (retryable) {
        throw new RetryableError(response.status, `${reason}: ${message}`, retryAfterMs(response));
      }
      throw new ApiError(response.status, reason, message);
    }, this.#retry);
  }

  /**
   * Walk a paged collection. `extract` pulls the items out of one page; the
   * caller is handed each page in turn along with the token that *produced*
   * it, so progress can be checkpointed and a scan resumed mid-collection.
   */
  async *paginate<TPage, TItem>(
    request: GetRequest,
    extract: (page: TPage) => {
      readonly items: readonly TItem[];
      readonly nextPageToken?: string | undefined;
      readonly incompleteSearch?: boolean | undefined;
    },
    startToken?: string,
  ): AsyncGenerator<{
    readonly items: readonly TItem[];
    readonly pageToken: string | undefined;
    readonly nextPageToken: string | undefined;
    readonly incompleteSearch: boolean;
  }> {
    let pageToken = startToken;
    for (;;) {
      const page = await this.get<TPage>({
        ...request,
        params: { ...request.params, ...(pageToken ? { pageToken } : {}) },
      });
      const { items, nextPageToken, incompleteSearch } = extract(page);
      yield {
        items,
        pageToken,
        nextPageToken,
        incompleteSearch: incompleteSearch ?? false,
      };
      if (!nextPageToken) return;
      pageToken = nextPageToken;
    }
  }
}
