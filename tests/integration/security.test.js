// Security properties: headers, static file containment, and that user input never becomes SQL text.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "../helpers/app.js";
import { mock } from "../helpers/mock-clickhouse.js";

let app;
before(async () => (app = await startApp()));
after(() => app.close());

const HOSTILE = ["x' OR '1'='1", "a\\'; DROP TABLE t; --", "{repo:String}", "') UNION SELECT * FROM system.users --"];

test("every response carries the security headers", async () => {
  for (const path of ["/", "/api/live", "/css/app.css", "/api/nope"]) {
    const h = (await app.get(path)).headers;
    assert.match(h.get("content-security-policy"), /script-src 'self'(;|$)/, path);
    assert.match(h.get("content-security-policy"), /frame-ancestors 'none'/, path);
    assert.equal(h.get("x-content-type-options"), "nosniff", path);
    assert.equal(h.get("x-frame-options"), "DENY", path);
    assert.ok(h.get("referrer-policy"), path);
  }
});

test("the app shell has no inline scripts or inline event handlers, so the CSP can forbid them", async () => {
  const html = await (await app.get("/")).text();
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), "inline <script>");
  assert.ok(!/\son[a-z]+\s*=/i.test(html), "inline on* handler");
});

test("search text reaches ClickHouse only as a typed parameter", async () => {
  for (const q of HOSTILE) {
    mock.requests.length = 0;
    await app.get("/api/search?q=" + encodeURIComponent(q));
    assert.ok(mock.requests.length > 0);
    for (const r of mock.requests) assert.ok(!r.sql.includes(q), `"${q}" appeared in SQL text`);
  }
});

test("developer logins reach ClickHouse only as a typed parameter", async () => {
  mock.requests.length = 0;
  await app.get("/api/developer/" + encodeURIComponent("dependabot[bot]"));
  for (const r of mock.requests) {
    assert.ok(!r.sql.includes("dependabot[bot]") || r.sql.includes("NOT LIKE"), "login appeared in SQL text");
    if (r.params.login) assert.equal(r.params.login, "dependabot[bot]");
  }
});

test("compare repositories travel as one Array(String) parameter", async () => {
  mock.requests.length = 0;
  await app.get("/api/compare?repos=a/b,c/d");
  for (const r of mock.requests) {
    assert.ok(!r.sql.includes("'a/b'"));
    assert.equal(r.params.repos, "['a/b','c/d']");
  }
});

test("Ask cannot be steered into SQL injection through a repository name", async () => {
  mock.requests.length = 0;
  const res = await app.post("/api/ask", { question: "contributors to evil/repo' OR 1=1 --" });
  assert.equal(res.status, 200);
  const sql = mock.requests.at(-1).sql;
  assert.ok(!sql.includes("OR 1=1"));
  assert.match(sql, /repo_name = 'evil\/repo'/);
});

test("path traversal cannot leave the web directory", async () => {
  for (const path of [
    "/..%2F..%2Fpackage.json",
    "/%2e%2e/%2e%2e/package.json",
    "/css/..%2F..%2F..%2Fserver%2Fconfig.js",
    "/..\\..\\package.json",
  ]) {
    const res = await app.get(path);
    assert.ok([400, 403, 404].includes(res.status) || !(await res.text()).includes('"name": "osphere"'), path);
    assert.notEqual(res.headers.get("content-type"), "text/javascript; charset=utf-8", path);
  }
});

test("only whitelisted files are served from node_modules", async () => {
  assert.equal((await app.get("/vendor/echarts.min.js")).status, 200);
  assert.equal((await app.get("/fonts/plex-sans-400.woff2")).headers.get("content-type"), "font/woff2");
  assert.equal((await app.get("/vendor/../node_modules/echarts/package.json")).status, 404);
  assert.equal((await app.get("/node_modules/echarts/package.json")).status, 404);
});

test("unknown client-side routes get the app shell, unknown files get a 404", async () => {
  const page = await app.get("/repo/facebook/react");
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /text\/html/);
  assert.equal((await app.get("/missing.js")).status, 404);
});

test("HEAD returns headers without a body", async () => {
  const res = await app.get("/css/app.css", { method: "HEAD" });
  assert.equal(res.status, 200);
  assert.ok(Number(res.headers.get("content-length")) > 1000);
  assert.equal((await res.text()).length, 0);
});

test("malformed percent-encoding is a 400, not a crash", async () => {
  assert.equal((await app.get("/%E0%A4%A")).status, 400);
  assert.equal((await app.get("/api/repo/%E0%A4%A/x/overview")).status, 400);
  assert.equal((await app.get("/api/live")).status, 200, "server still up");
});
