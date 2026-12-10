import type { Clock } from "../../src/google/throttle.js";

/** A clock that jumps forward instead of waiting, so tests stay instant. */
export class FakeClock implements Clock {
  #now: number;
  readonly slept: number[] = [];

  constructor(start = 0) {
    this.#now = start;
  }

  now(): number {
    return this.#now;
  }

  advance(ms: number): void {
    this.#now += ms;
  }

  sleep(ms: number): Promise<void> {
    this.slept.push(ms);
    this.#now += ms;
    return Promise.resolve();
  }
}
