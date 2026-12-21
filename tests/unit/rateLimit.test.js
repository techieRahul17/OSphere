import { test } from "node:test";
import assert from "node:assert/strict";
import { RateLimiter, clientKey } from "../../server/http/rateLimit.js";

test("allows up to the limit, then refuses with a retry hint", () => {
  let now = 0;
  const rl = new RateLimiter(3, 60_000, () => now);
  assert.deepEqual(
    [1, 2, 3].map(() => rl.take("a").allowed),
    [true, true, true]
  );
  const denied = rl.take("a");
  assert.equal(denied.allowed, false);
  assert.equal(denied.retryAfterSec, 60);
  now = 45_500;
  assert.equal(rl.take("a").retryAfterSec, 15);
});

test("starts a fresh window after the window elapses", () => {
  let now = 0;
  const rl = new RateLimiter(1, 1000, () => now);
  assert.equal(rl.take("a").allowed, true);
  assert.equal(rl.take("a").allowed, false);
  now = 1000;
  assert.equal(rl.take("a").allowed, true);
});

test("counts clients separately and reports what remains", () => {
  const rl = new RateLimiter(2);
  assert.equal(rl.take("a").remaining, 1);
  assert.equal(rl.take("b").remaining, 1);
  assert.equal(rl.take("a").remaining, 0);
});

test("a limit of 0 disables limiting", () => {
  const rl = new RateLimiter(0);
  for (let i = 0; i < 100; i++) assert.equal(rl.take("a").allowed, true);
});

test("expired buckets are swept once the table grows large", () => {
  let now = 0;
  const rl = new RateLimiter(1, 1000, () => now);
  for (let i = 0; i < 10_001; i++) rl.take("ip" + i);
  now = 2000;
  rl.take("fresh");
  assert.equal(rl.buckets.size, 1);
});

test("clientKey trusts X-Forwarded-For only behind a trusted proxy", () => {
  const req = { headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" }, socket: { remoteAddress: "10.0.0.1" } };
  assert.equal(clientKey(req, false), "10.0.0.1");
  assert.equal(clientKey(req, true), "203.0.113.9");
  assert.equal(clientKey({ headers: {}, socket: { remoteAddress: "::1" } }, true), "::1");
  assert.equal(clientKey({ headers: {} }, false), "unknown");
});
