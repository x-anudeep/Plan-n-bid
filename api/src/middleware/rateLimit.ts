// Fixed-window rate limiter, in memory (one per app instance). Enough for one API
// process; move the counters to Postgres or Redis before running several instances.
import { tooManyRequests } from './errors.js';

export type RateLimiter = {
  /** Counts one hit for `key`; throws 429 when more than `max` hits fall in `windowMs`. */
  hit(key: string, max: number, windowMs: number): void;
  reset(): void;
};

export function createRateLimiter(now: () => number = Date.now): RateLimiter {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return {
    hit(key, max, windowMs) {
      const t = now();
      if (buckets.size > 10_000) for (const [k, b] of buckets) if (b.resetAt <= t) buckets.delete(k);
      const b = buckets.get(key);
      if (!b || b.resetAt <= t) {
        buckets.set(key, { count: 1, resetAt: t + windowMs });
        return;
      }
      b.count++;
      if (b.count > max) throw tooManyRequests();
    },
    reset: () => buckets.clear(),
  };
}

const MIN = 60_000;
/** Limits for sending links and codes (README §5.3): per email and per IP. */
export const SEND_LIMITS = {
  perEmail: { max: 5, windowMs: 15 * MIN },
  perIp: { max: 30, windowMs: 15 * MIN },
};
/** Code / link checks per IP (guessing). */
export const VERIFY_LIMITS = { perIp: { max: 60, windowMs: 15 * MIN } };
