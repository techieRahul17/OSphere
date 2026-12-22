// Live smoke tests against the real data source (the public ClickHouse playground by default).
// Run nightly, not on pull requests: they depend on the network and on a third-party service.
//   npm run test:live
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let server;
let base;
before(async () => {
  process.env.OSPHERE_AI = "off";
  process.env.OSPHERE_LOG_REQUESTS = "off";
  const { createApp } = await import("../../server/app.js");
  server = createApp();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

const get = async (path) => {
  const res = await fetch(base + path);
  assert.equal(res.status, 200, `${path}: ${res.status}`);
  return res.json();
};

test("ClickHouse is reachable", { timeout: 30_000 }, async () => {
  const h = await get("/api/health");
  assert.equal(h.clickhouse.ok, true, h.clickhouse.error);
});

test("the data window still has full coverage", { timeout: 60_000 }, async () => {
  const p = await get("/api/pulse");
  // A healthy day has millions of events and ~100K stars; a collapse to a small fraction means ingest gaps.
  assert.ok(p.totals.events > 1_000_000, `only ${p.totals.events} events in the last 24 hours of the window`);
  assert.ok(p.totals.stars > 20_000, `only ${p.totals.stars} stars in the last 24 hours of the window`);
  assert.ok(new Set(p.series.map((s) => s.t)).size >= 20, "hourly series has gaps");
});

test("trending and rising owners return results", { timeout: 60_000 }, async () => {
  const t = await get("/api/trending?days=7");
  assert.ok(t.repos.length >= 10);
  assert.equal(t.repos[0].spark.length, 7);
  assert.ok((await get("/api/creators?days=7")).creators.length >= 5);
});

test("a well-known repository resolves with history", { timeout: 60_000 }, async () => {
  const o = await get("/api/repo/facebook/react/overview");
  assert.equal(o.found, true);
  assert.ok(o.stars > 200_000);
  assert.ok(o.prs_merged > 0, "merged pull requests are detected (merged flag gap handled)");
  const lower = await get("/api/repo/FACEBOOK/react/overview");
  assert.equal(lower.redirect, "facebook/react");
  const stars = await get("/api/repo/facebook/react/stars");
  assert.ok(stars.points.length > 100);
});

test("the built-in answers run against the real schema", { timeout: 90_000 }, async () => {
  for (const question of [
    "Most starred repositories in the last 7 days",
    "Top contributors to facebook/react",
    "What happened on GitHub in the last 24 hours?",
  ]) {
    const res = await fetch(base + "/api/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question }),
    });
    const body = await res.json();
    assert.equal(body.error, null, `${question}: ${body.error}`);
    assert.ok(body.result.rows > 0, question);
  }
});

test("merged pull requests are counted in the newest data", { timeout: 60_000 }, async () => {
  // Guards against another change in how GH Archive records merges (docs/data-notes.md).
  const flow = await get("/api/repo/facebook/react/flow");
  const last = flow.points.at(-1);
  assert.ok(last.prs_merged > 0, `facebook/react shows no merged pull requests in ${last.month}`);
});

test("coverage returns two years of weeks up to the newest event", { timeout: 90_000 }, async () => {
  const c = await get("/api/coverage");
  assert.ok(c.weeks.length >= 100, `only ${c.weeks.length} weeks`);
  assert.ok(c.newest > c.end, "the source has events after the data end");
  assert.ok(
    c.weeks.every((w) => w.events > 0),
    "every week has events"
  );
});
