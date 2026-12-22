// The loader against a fake GH Archive and a fake ClickHouse: exactly-once loading, replay, gaps and failures.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { startMockArchive, startMockWriter } from "../helpers/mock-ingest.js";
import { createWriter, WriterError } from "../../ingest/writer.js";
import { loadHour, loadRange, findGaps, lastDoneHour } from "../../ingest/loader.js";
import { parseHour, fileTime } from "../../ingest/hours.js";
import * as E from "../fixtures/gharchive-events.js";

const line = (e) => JSON.stringify(e);
const H15 = parseHour("2026-02-10T15");
const H16 = parseHour("2026-02-10T16");
const H17 = parseHour("2026-02-10T17");
const H18 = parseHour("2026-02-10T18");

let archive;
let ch;
let writer;
let options;

before(async () => {
  archive = await startMockArchive({});
  ch = await startMockWriter();
  writer = createWriter({ url: ch.url, user: "loader", password: "secret", database: "osphere" });
  options = { writer, archive: archive.url, backoffMs: 1 };
});
after(async () => {
  await archive.close();
  await ch.close();
});
beforeEach(() => {
  archive.state.files = {
    "2026-02-10-15": E.ALL.map(line),
    "2026-02-10-16": [line(E.watch), "{not json", line({ ...E.watch, type: "BrandNewEvent" })],
    // 17 is not published
  };
  archive.state.requests = [];
  archive.state.broken = new Set();
  Object.assign(ch.state, { events: [], log: [], statements: [], failInserts: 0 });
});

test("an hour is loaded once, with every event transformed and the log marked done", async () => {
  const result = await loadHour(H15, options);
  assert.deepEqual(result, { hour: "2026-02-10 15:00:00", status: "done", rows: E.ALL.length, skipped: 0 });
  assert.equal(ch.state.events.length, E.ALL.length);
  assert.ok(ch.state.events.every((e) => e.file_time === "2026-02-10 15:00:00"));
  assert.deepEqual(
    ch.state.log.map((r) => [r.hour, r.status]),
    [
      ["2026-02-10 15:00:00", "started"],
      ["2026-02-10 15:00:00", "done"],
    ]
  );
  assert.ok(!ch.state.statements.some((s) => s.startsWith("ALTER")), "a fresh hour needs no delete");

  assert.equal((await loadHour(H15, options)).status, "skipped");
  assert.equal(ch.state.events.length, E.ALL.length, "loading again adds nothing");
});

test("malformed lines and unknown event types are counted, not loaded", async () => {
  const result = await loadHour(H16, options);
  assert.equal(result.rows, 1);
  assert.equal(result.skipped, 2);
});

test("an unpublished hour changes nothing and stays a gap", async () => {
  assert.equal((await loadHour(H17, options)).status, "unpublished");
  assert.equal(ch.state.log.length, 0);
  assert.equal(ch.state.statements.filter((s) => !s.startsWith("SELECT")).length, 0);
});

test("an archive outage fails the hour without writing anything", async () => {
  archive.state.broken.add("2026-02-10-15");
  await assert.rejects(loadHour(H15, options), /GH Archive answered 503/);
  assert.equal(ch.state.log.length, 0);
  assert.equal(ch.state.events.length, 0);
});

test("an interrupted hour is cleaned up and loaded again", async () => {
  ch.state.failInserts = 1;
  await assert.rejects(
    loadHour(H15, options),
    (err) => err instanceof WriterError && /Memory limit exceeded/.test(err.message)
  );
  assert.equal(ch.state.log.at(-1).status, "started");

  ch.state.events.push({ file_time: "2026-02-10 15:00:00", partial: true });
  const result = await loadHour(H15, options);
  assert.equal(result.status, "done");
  assert.ok(ch.state.statements.some((s) => s.startsWith("ALTER TABLE github_events DELETE WHERE file_time")));
  assert.equal(ch.state.events.filter((e) => e.partial).length, 0, "partial rows are gone");
  assert.equal(ch.state.events.length, E.ALL.length);
});

test("replay reloads a done hour without duplicating it", async () => {
  await loadHour(H15, options);
  await loadHour(H15, { ...options, replay: true });
  assert.equal(ch.state.events.length, E.ALL.length);
  assert.deepEqual(
    ch.state.statements.filter((s) => s.startsWith("ALTER")).map((s) => s.split(" ")[2]),
    ["github_events", "repo_daily", "actor_daily"],
    "the hour is cleared from the raw table and from every rollup"
  );
});

test("loadRange retries transient failures and reports progress per hour", async () => {
  ch.state.failInserts = 2;
  const seen = [];
  const { results, failed } = await loadRange(H15, H18, { ...options, onHour: (r) => seen.push(r.status) });
  assert.equal(failed, null);
  assert.deepEqual(
    results.map((r) => r.status),
    ["done", "done", "unpublished"]
  );
  assert.deepEqual(seen, ["done", "done", "unpublished"]);
});

test("loadRange stops at an hour that keeps failing", async () => {
  ch.state.failInserts = 10;
  const { results, failed } = await loadRange(H15, H18, { ...options, retries: 2 });
  assert.deepEqual(results, []);
  assert.equal(failed.hour, "2026-02-10 15:00:00");
  assert.match(failed.error, /Memory limit exceeded/);
  assert.equal(archive.state.requests.filter((r) => r.includes("-16.")).length, 0, "later hours were not attempted");
});

test("gaps and the newest loaded hour come from the log", async () => {
  assert.equal(await lastDoneHour(writer), null);
  await loadRange(H15, H18, options);
  const gaps = await findGaps(writer, parseHour("2026-02-10T14"), parseHour("2026-02-10T19"));
  assert.deepEqual(gaps.missing.map(fileTime), ["2026-02-10 14:00:00", "2026-02-10 17:00:00", "2026-02-10 18:00:00"]);
  assert.deepEqual(
    gaps.spans.map(([a, b]) => [fileTime(a), fileTime(b)]),
    [
      ["2026-02-10 14:00:00", "2026-02-10 15:00:00"],
      ["2026-02-10 17:00:00", "2026-02-10 19:00:00"],
    ]
  );
  assert.equal(await lastDoneHour(writer), "2026-02-10 16:00:00");
});

test("the writer sends credentials in headers and values as typed parameters", async () => {
  await loadHour(H15, options);
  const select = ch.state.statements.find((s) => s.includes("FROM ingest_log"));
  assert.match(select, /hour >= \{from:DateTime\} AND hour < \{to:DateTime\}/);
});

test("an unreachable ClickHouse is reported clearly", async () => {
  const dead = createWriter({ url: "http://127.0.0.1:1", user: "x", database: "osphere" });
  await assert.rejects(
    dead.select("SELECT 1"),
    (err) => err instanceof WriterError && /not reachable/.test(err.message)
  );
});

test("the command line loads, reports gaps and low coverage, and exits with a meaningful code", async () => {
  const { execFile } = await import("node:child_process");
  const run = (...args) =>
    new Promise((resolve) => {
      const env = {
        ...process.env,
        OSPHERE_INGEST_URL: ch.url,
        OSPHERE_INGEST_USER: "loader",
        GHARCHIVE_URL: archive.url,
      };
      execFile(process.execPath, ["scripts/ingest.js", ...args], { env }, (err, stdout, stderr) =>
        resolve({
          code: err ? err.code : 0,
          lines: stdout
            .trim()
            .split("\n")
            .filter(Boolean)
            .map((l) => JSON.parse(l)),
          stderr,
        })
      );
    });

  const load = await run("load", "--from", "2026-02-10T15", "--to", "2026-02-10T18");
  assert.equal(load.code, 0, load.stderr);
  assert.deepEqual(
    load.lines.map((l) => l.status ?? l.msg),
    ["done", "done", "unpublished", "Finished."]
  );
  assert.equal(ch.state.events.length, E.ALL.length + 1);

  const gaps = await run("gaps", "--from", "2026-02-10T15", "--to", "2026-02-10T18");
  assert.equal(gaps.code, 1);
  assert.deepEqual(gaps.lines[0].gap, { from: "2026-02-10 17:00:00", to: "2026-02-10 18:00:00" });

  // Coverage drill: stars fall to a quarter of normal while pushes grow.
  const drill = (stars) => [
    ...Array.from({ length: 28 }, (_, i) => new Date(Date.UTC(2026, 0, 13 + i)).toISOString().slice(0, 10)).flatMap(
      (day) => [
        { day, type: "PushEvent", events: 2_000_000 },
        { day, type: "WatchEvent", events: 80_000 },
      ]
    ),
    { day: "2026-02-10", type: "PushEvent", events: 2_400_000 },
    { day: "2026-02-10", type: "WatchEvent", events: stars },
  ];
  ch.state.daily = drill(20_000);
  const low = await run("coverage", "--day", "2026-02-10");
  assert.equal(low.code, 1, low.stderr);
  assert.equal(low.lines[0].low.type, "WatchEvent");
  assert.equal(low.lines.at(-1).status, "low");
  ch.state.daily = drill(78_000);
  const normal = await run("coverage", "--day", "2026-02-10");
  assert.equal(normal.code, 0, normal.stderr);
  assert.equal(normal.lines.at(-1).status, "ok");
  ch.state.daily = [];
  const unknown = await run("coverage", "--day", "2026-02-10");
  assert.equal(unknown.code, 0, "a new cluster has no baseline yet and must not raise an alert every day");
  assert.equal(unknown.lines.at(-1).status, "unknown");

  const bad = await run("load", "--from", "2026-02-10");
  assert.equal(bad.code, 2);
  assert.match(bad.stderr, /--to is required/);
});
