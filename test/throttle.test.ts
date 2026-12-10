import { describe, expect, it } from "vitest";

import {
  ExhaustedError,
  QuotaBucket,
  RetryableError,
  withRetry,
} from "../src/google/throttle.js";
import { FakeClock } from "./fakes/clock.js";

describe("QuotaBucket", () => {
  it("spends units without waiting while budget remains", async () => {
    const clock = new FakeClock();
    const bucket = new QuotaBucket({ unitsPerMinute: 600, clock });
    await bucket.take(600);
    expect(clock.slept).toEqual([]);
    expect(bucket.available).toBeCloseTo(0, 5);
  });

  it("waits for a refill once the budget is spent", async () => {
    const clock = new FakeClock();
    const bucket = new QuotaBucket({ unitsPerMinute: 600, clock });
    await bucket.take(600);
    await bucket.take(100);
    // 600 units a minute is 10 a second, so 100 units needs about 10 seconds.
    expect(clock.slept.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(10_000);
  });

  it("never refills past one minute's budget", () => {
    const clock = new FakeClock();
    const bucket = new QuotaBucket({ unitsPerMinute: 600, clock });
    clock.advance(600_000);
    expect(bucket.available).toBe(600);
  });

  it("clamps a request larger than the bucket rather than deadlocking", async () => {
    const clock = new FakeClock();
    const bucket = new QuotaBucket({ unitsPerMinute: 100, clock });
    await expect(bucket.take(100_000)).resolves.toBeUndefined();
  });

  it("rejects a nonsensical budget", () => {
    expect(() => new QuotaBucket({ unitsPerMinute: 0 })).toThrow(RangeError);
  });
});

describe("withRetry", () => {
  const options = (clock: FakeClock) => ({ clock, random: () => 1, baseDelayMs: 1_000 });

  it("returns the first success without sleeping", async () => {
    const clock = new FakeClock();
    await expect(withRetry(() => Promise.resolve("ok"), options(clock))).resolves.toBe("ok");
    expect(clock.slept).toEqual([]);
  });

  it("retries a retryable failure and succeeds", async () => {
    const clock = new FakeClock();
    let calls = 0;
    const result = await withRetry(() => {
      calls += 1;
      if (calls < 3) throw new RetryableError(429, "slow down");
      return Promise.resolve("ok");
    }, options(clock));
    expect(result).toBe("ok");
    expect(calls).toBe(3);
  });

  it("backs off exponentially", async () => {
    const clock = new FakeClock();
    await withRetry(
      () => {
        throw new RetryableError(429, "slow down");
      },
      { ...options(clock), maxAttempts: 4 },
    ).catch(() => undefined);
    expect(clock.slept).toEqual([1_000, 2_000, 4_000]);
  });

  it("honours Retry-After when it is longer than the backoff", async () => {
    const clock = new FakeClock();
    await withRetry(
      () => {
        throw new RetryableError(429, "slow down", 30_000);
      },
      { ...options(clock), maxAttempts: 2 },
    ).catch(() => undefined);
    expect(clock.slept).toEqual([30_000]);
  });

  it("gives up after the last attempt", async () => {
    const clock = new FakeClock();
    await expect(
      withRetry(
        () => {
          throw new RetryableError(500, "boom");
        },
        { ...options(clock), maxAttempts: 2 },
      ),
    ).rejects.toBeInstanceOf(ExhaustedError);
  });

  it("does not retry an error that is not retryable", async () => {
    const clock = new FakeClock();
    let calls = 0;
    await expect(
      withRetry(() => {
        calls += 1;
        throw new Error("permission denied");
      }, options(clock)),
    ).rejects.toThrow("permission denied");
    expect(calls).toBe(1);
  });
});
