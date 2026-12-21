// Fixed-window rate limiter keyed by client address. Protects the expensive endpoints
// (free-form SQL and the assistant) from runaway loops and casual abuse.

export class RateLimiter {
  /**
   * @param {number} limit   requests allowed per window; 0 disables the limiter
   * @param {number} windowMs window length in milliseconds
   * @param {() => number} now clock, injectable for tests
   */
  constructor(limit, windowMs = 60_000, now = Date.now) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
    this.buckets = new Map();
  }

  /** Returns { allowed, remaining, retryAfterSec }. */
  take(key) {
    if (!this.limit) return { allowed: true, remaining: Infinity, retryAfterSec: 0 };
    const t = this.now();
    let b = this.buckets.get(key);
    if (!b || t >= b.resetAt) {
      b = { count: 0, resetAt: t + this.windowMs };
      this.buckets.set(key, b);
      if (this.buckets.size > 10_000) this.#sweep(t);
    }
    if (b.count >= this.limit) {
      return { allowed: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((b.resetAt - t) / 1000)) };
    }
    b.count++;
    return { allowed: true, remaining: this.limit - b.count, retryAfterSec: 0 };
  }

  #sweep(t) {
    for (const [k, b] of this.buckets) if (t >= b.resetAt) this.buckets.delete(k);
  }
}

/** Client address for rate limiting. X-Forwarded-For is honoured only behind a trusted proxy. */
export function clientKey(req, trustProxy) {
  if (trustProxy) {
    const fwd = req.headers["x-forwarded-for"];
    if (typeof fwd === "string" && fwd.trim()) return fwd.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}
