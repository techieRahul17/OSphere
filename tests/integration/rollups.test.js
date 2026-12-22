// With OSPHERE_ROLLUPS=on the star and flow endpoints read the daily rollups, and answer in the same shape.
// Equal numbers are checked against a real server in tests/clickhouse.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startMockClickHouse } from "../helpers/mock-clickhouse.js";
import { startApp } from "../helpers/app.js";

let ch;
let app;
before(async () => {
  ch = await startMockClickHouse();
  app = await startApp({ CLICKHOUSE_URL: ch.url, OSPHERE_ROLLUPS: "on" });
});
after(async () => {
  await app.close();
  await ch.close();
});

async function sqlFor(path) {
  const from = ch.requests.length;
  const res = await app.get(path);
  assert.equal(res.status, 200, path);
  return { body: await res.json(), sql: ch.requests.slice(from).map((r) => r.sql) };
}

test("star history and flow never touch the raw table", async () => {
  for (const path of ["/api/repo/facebook/react/stars", "/api/repo/facebook/react/flow"]) {
    const { body, sql } = await sqlFor(path);
    const reads = sql.filter((s) => s.includes("repo_daily"));
    assert.equal(reads.length, 1, path);
    assert.doesNotMatch(reads[0], /github_events/);
    assert.ok(body.points.length > 0);
  }
});

test("trending takes candidates from the rollup but still counts unique accounts", async () => {
  const { body, sql } = await sqlFor("/api/trending?days=7");
  const top = sql.find((s) => s.includes("LIMIT 25"));
  assert.match(top, /uniq\(actor_login\) AS stars\s+FROM github_events/);
  assert.match(top, /repo_name IN \(\s*SELECT r\.repo_name FROM repo_daily/);
  assert.equal(body.repos[0].repo, "openclaw/openclaw");
  assert.equal(body.repos[0].forks, 240 * 7);
});

test("compare reads counts from the rollup and contributors from the raw table", async () => {
  const { body, sql } = await sqlFor("/api/compare?repos=facebook/react,vuejs/vue");
  assert.equal(sql.filter((s) => s.includes("FROM repo_daily")).length, 2);
  assert.equal(sql.filter((s) => s.includes("uniqIf(actor_login")).length, 1);
  assert.equal(body.totals[0].stars, 1000);
  assert.equal(body.totals[1].contributors, 31);
});
