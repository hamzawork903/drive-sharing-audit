/**
 * Quota budgeting and retry.
 *
 * Google meters the Drive API in *quota units*, not calls: a list costs about
 * 100 units and a metadata read about 5. Limits are roughly 1,000,000 units
 * per minute for the whole Cloud project and 325,000 per minute per user.
 * The per-user allowance applies to each impersonated user separately, but
 * every call shares the one project pool, so the project pool is what bounds
 * how many users can be scanned at once.
 *
 * Costs and limits differ between older and newer Cloud projects, so both are
 * configurable and the defaults are deliberately conservative.
 */

export const QUOTA_UNITS = {
  /** files.list, permissions.list, drives.list and similar. */
  list: 100,
  /** files.get, revisions.get and similar. */
  get: 5,
} as const;

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export interface BucketOptions {
  /** Units granted per minute. */
  readonly unitsPerMinute: number;
  readonly clock?: Clock;
}

/**
 * A token bucket measured in quota units. Capacity equals one minute's budget,
 * so a scan may burst up to a minute's worth and is then paced by the refill.
 */
export class QuotaBucket {
  readonly #capacity: number;
  readonly #perMs: number;
  readonly #clock: Clock;
  #available: number;
  #updated: number;

  constructor(options: BucketOptions) {
    if (options.unitsPerMinute <= 0) throw new RangeError("unitsPerMinute must be positive");
    this.#capacity = options.unitsPerMinute;
    this.#perMs = options.unitsPerMinute / 60_000;
    this.#clock = options.clock ?? systemClock;
    this.#available = options.unitsPerMinute;
    this.#updated = this.#clock.now();
  }

  #refill(): void {
    const now = this.#clock.now();
    const elapsed = now - this.#updated;
    if (elapsed <= 0) return;
    this.#available = Math.min(this.#capacity, this.#available + elapsed * this.#perMs);
    this.#updated = now;
  }

  /** Units currently available. Exposed for tests and for progress output. */
  get available(): number {
    this.#refill();
    return this.#available;
  }

  /**
   * Wait until `units` are available, then spend them. A request larger than
   * the whole bucket is clamped rather than deadlocking.
   */
  async take(units: number): Promise<void> {
    const wanted = Math.min(units, this.#capacity);
    for (;;) {
      this.#refill();
      if (this.#available >= wanted) {
        this.#available -= wanted;
        return;
      }
      const shortfall = wanted - this.#available;
      await this.#clock.sleep(Math.max(1, Math.ceil(shortfall / this.#perMs)));
    }
  }
}

export class RetryableError extends Error {
  readonly status: number;
  readonly retryAfterMs: number | undefined;

  constructor(status: number, message: string, retryAfterMs?: number) {
    super(message);
    this.name = "RetryableError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

/** Thrown when a call keeps failing after every retry has been used. */
export class ExhaustedError extends Error {
  readonly attempts: number;
  readonly lastStatus: number;

  constructor(attempts: number, lastStatus: number, message: string) {
    super(message);
    this.name = "ExhaustedError";
    this.attempts = attempts;
    this.lastStatus = lastStatus;
  }
}

export interface RetryOptions {
  readonly maxAttempts?: number;
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly clock?: Clock;
  /** Injectable for tests; defaults to Math.random. */
  readonly random?: () => number;
}

/**
 * Retry with exponential backoff and full jitter. Full jitter rather than a
 * fixed multiplier matters here because a domain scan runs many users in
 * parallel: without jitter they all back off and then retry in step, which
 * reproduces the overload that caused the backoff.
 */
export async function withRetry<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 5;
  const baseDelayMs = options.baseDelayMs ?? 1_000;
  const maxDelayMs = options.maxDelayMs ?? 64_000;
  const clock = options.clock ?? systemClock;
  const random = options.random ?? Math.random;

  let lastStatus = 0;
  let lastMessage = "";

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof RetryableError)) throw error;
      lastStatus = error.status;
      lastMessage = error.message;
      if (attempt === maxAttempts) break;

      const ceiling = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const jittered = Math.floor(random() * ceiling);
      await clock.sleep(Math.max(error.retryAfterMs ?? 0, jittered));
    }
  }

  throw new ExhaustedError(
    maxAttempts,
    lastStatus,
    `gave up after ${String(maxAttempts)} attempts: ${lastMessage}`,
  );
}
