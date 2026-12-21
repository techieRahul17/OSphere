// ClickHouse is down: the app must stay up, report it on /api/health and answer with 503s.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "../helpers/app.js";

let app;
before(async () => (app = await startApp({ CLICKHOUSE_URL: "http://127.0.0.1:1", CLICKHOUSE_TIMEOUT_MS: "1500" })));
after(() => app.close());

test("health reports ClickHouse as unreachable but still answers 200", async () => {
  const res = await app.get("/api/health");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.clickhouse.ok, false);
  assert.match(body.clickhouse.error, /Could not reach ClickHouse/);
});

test("data endpoints answer 503 with a readable message", async () => {
  const res = await app.get("/api/pulse");
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /Could not reach ClickHouse/);
});

test("the liveness probe does not depend on ClickHouse", async () => {
  assert.equal((await app.get("/api/live")).status, 200);
});
