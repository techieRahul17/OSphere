import { test } from "node:test";
import assert from "node:assert/strict";
import { guardSql, SqlGuardError } from "../../server/sqlGuard.js";

const rejects = (sql, pattern) =>
  assert.throws(
    () => guardSql(sql),
    (err) => err instanceof SqlGuardError && pattern.test(err.message)
  );

test("wraps a valid SELECT in a 1,000-row cap", () => {
  assert.equal(guardSql("SELECT 1"), "SELECT * FROM (\nSELECT 1\n) LIMIT 1000");
});

test("accepts WITH queries and is case-insensitive", () => {
  assert.match(guardSql("with x as (select 1) select * from x"), /^SELECT \* FROM \(\nwith x/);
});

test("strips comments and trailing semicolons", () => {
  assert.equal(guardSql("-- note\nSELECT /* inline */ 1;;  "), "SELECT * FROM (\nSELECT   1\n) LIMIT 1000");
});

test("rejects empty, non-string and oversized input", () => {
  rejects("", /empty/);
  rejects("   ", /empty/);
  rejects(undefined, /empty/);
  rejects({ sql: "SELECT 1" }, /empty/);
  rejects("SELECT " + "1,".repeat(10001) + "1", /too long/);
});

test("rejects anything that is not a SELECT", () => {
  for (const sql of [
    "DROP TABLE github_events",
    "INSERT INTO t VALUES (1)",
    "ALTER TABLE t DELETE WHERE 1",
    "SHOW TABLES",
    "OPTIMIZE TABLE t",
    "KILL QUERY WHERE 1",
    "SYSTEM SHUTDOWN",
  ]) {
    rejects(sql, /Only SELECT/);
  }
});

test("rejects multiple statements, including ones hidden behind comments", () => {
  rejects("SELECT 1; DROP TABLE t", /one statement/);
  rejects("SELECT 1 /* x */ ; SELECT 2", /one statement/);
});

test("ignores semicolons and keywords inside string literals", () => {
  assert.doesNotThrow(() => guardSql("SELECT 'a;b' AS s"));
  assert.doesNotThrow(() => guardSql("SELECT 'SETTINGS readonly=0' AS s"));
  assert.doesNotThrow(() => guardSql("SELECT 'it\\'s; fine' AS s"));
});

test("a comment cannot smuggle a second statement past the guard", () => {
  rejects("SELECT 1 -- harmless\n; DROP TABLE t", /one statement/);
});

test("rejects INTO OUTFILE, FORMAT and SETTINGS", () => {
  rejects("SELECT 1 INTO OUTFILE '/tmp/x'", /OUTFILE/);
  rejects("SELECT 1 FORMAT CSV", /FORMAT/);
  rejects("SELECT 1 SETTINGS readonly = 0", /SETTINGS/);
  rejects("SELECT 1 settings max_execution_time=1000", /SETTINGS/);
});

test("rejects external table functions", () => {
  for (const fn of [
    "url('http://x', CSV)",
    "s3('http://x')",
    "file('/etc/passwd')",
    "remote('h', db.t)",
    "mysql('h','d','t','u','p')",
    "postgresql('h','d','t','u','p')",
    "executable('x', TSV, 'a String')",
    "cluster('c', db.t)",
    "URL ('http://x')",
  ]) {
    rejects(`SELECT * FROM ${fn}`, /External table functions/);
  }
});

test("allows ordinary functions whose names contain blocked words", () => {
  assert.doesNotThrow(() => guardSql("SELECT fileSize, inputs, urlPath FROM t"));
  assert.doesNotThrow(() => guardSql("SELECT domain(repo_url) FROM t"));
});

test("rejects system tables", () => {
  rejects("SELECT * FROM system.users", /System tables/);
  rejects("SELECT * FROM SYSTEM . tables", /System tables/);
});
