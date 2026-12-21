import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "../helpers/app.js";

let app;
before(async () => (app = await startApp({ OSPHERE_RATE_SQL: "2", OSPHERE_RATE_ASK: "1" })));
after(() => app.close());

test("free-form SQL is limited per client", async () => {
  const run = () => app.post("/api/sql", { sql: "SELECT 1" });
  assert.equal((await run()).status, 200);
  assert.equal((await run()).status, 200);
  const limited = await run();
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
  assert.match((await limited.json()).error, /Too many requests/);
});

test("Ask and summaries share the assistant limit but not the SQL one", async () => {
  assert.equal((await app.post("/api/ask", { question: "most starred repos" })).status, 200);
  assert.equal((await app.post("/api/ask", { question: "most starred repos" })).status, 429);
  assert.equal((await app.post("/api/repo/facebook/react/brief", {})).status, 200, "brief has its own bucket");
  assert.equal((await app.post("/api/repo/facebook/react/brief", {})).status, 429);
});

test("read-only endpoints are not limited", async () => {
  for (let i = 0; i < 10; i++) assert.equal((await app.get("/api/live")).status, 200);
});
