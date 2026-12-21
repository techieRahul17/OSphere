import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { startMockClickHouse, mock, UNKNOWN_COLUMN_ERROR } from "../helpers/mock-clickhouse.js";

let ch;
let CH;
before(async () => {
  ch = await startMockClickHouse();
  process.env.CLICKHOUSE_URL = ch.url + "/";
  process.env.CLICKHOUSE_USER = "reader";
  process.env.CLICKHOUSE_PASSWORD = "secret";
  process.env.CLICKHOUSE_TIMEOUT_MS = "2000";
  CH = await import("../../server/clickhouse.js");
});
after(() => ch.close());
beforeEach(() => {
  CH.resetClickHouseState();
  mock.requests.length = 0;
  mock.readonly = 1;
  mock.down = false;
});

test("encodeParam uses ClickHouse's escaped format", () => {
  assert.equal(CH.encodeParam("a\\b\tc\nd\re"), "a\\\\b\\tc\\nd\\re");
  assert.equal(CH.encodeParam(42), "42");
  assert.equal(CH.encodeParam(["a", "it's", "b\\c"]), "['a','it\\'s','b\\\\c']");
  assert.equal(CH.encodeParam([1, 2]), "[1,2]");
  assert.equal(CH.encodeParam(new Date("2026-03-01T00:00:00Z")), "2026-03-01 00:00:00");
});

test("cleanError keeps the message and drops the code and version", () => {
  assert.equal(
    CH.cleanError(UNKNOWN_COLUMN_ERROR),
    "Missing columns: 'nope' while processing query: 'SELECT nope', required columns: 'nope'. (UNKNOWN_IDENTIFIER)"
  );
  assert.equal(CH.cleanError("plain failure"), "plain failure");
  assert.equal(CH.cleanError("x".repeat(3000)).length, 1500);
});

test("query sends parameters separately from the SQL, with credentials in headers", async () => {
  const sql = "SELECT 1 FROM t WHERE repo_name = {repo:String}";
  const r = await CH.query(sql, { repo: "x' OR 1=1" });
  const req = mock.requests.at(-1);
  assert.equal(req.sql, sql);
  assert.equal(req.params.repo, "x' OR 1=1");
  assert.equal(req.user, "reader");
  assert.equal(req.settings.default_format, "JSON");
  assert.equal(req.settings.output_format_json_quote_64bit_integers, "0");
  assert.equal(r.cached, false);
  assert.ok(r.statistics);
});

test("a read-only user gets no extra settings", async () => {
  await CH.query("SELECT 2");
  assert.equal(mock.requests.at(-1).settings.readonly, undefined);
});

test("a writable user gets read-only and resource limits on every query", async () => {
  mock.readonly = 0;
  await CH.query("SELECT 2");
  const s = mock.requests.at(-1).settings;
  assert.equal(s.readonly, "2");
  assert.equal(s.max_execution_time, "20");
  assert.equal(s.max_result_rows, "10000");
  assert.equal(s.result_overflow_mode, "break");
});

test("results are cached by SQL and parameters unless caching is off", async () => {
  await CH.query("SELECT 3", { a: 1 });
  const n = mock.requests.length;
  assert.equal((await CH.query("SELECT 3", { a: 1 })).cached, true);
  assert.equal(mock.requests.length, n);
  assert.equal((await CH.query("SELECT 3", { a: 2 })).cached, false);
  assert.equal((await CH.query("SELECT 3", { a: 1 }, { cache: false })).cached, false);
});

test("server errors become ClickHouseError with the exception code", async () => {
  await assert.rejects(CH.query("SELECT * FROM (\nSELECT nope\n) LIMIT 1000"), (err) => {
    assert.ok(err instanceof CH.ClickHouseError);
    assert.equal(err.code, "47");
    assert.match(err.message, /^Missing columns/);
    return true;
  });
});

test("an HTTP failure without an exception header keeps the status as its code", async () => {
  mock.down = true;
  await assert.rejects(CH.ping(), (err) => err.code === "503" && err.message === "Service unavailable");
});
// The "server not reachable at all" path is covered in tests/integration/unreachable.test.js.

test("ping measures a round trip", async () => {
  assert.equal(typeof (await CH.ping()), "number");
});
