import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { parseHour, archiveName, fileTime, hourRange, missingHours, spans, addHours } from "../../ingest/hours.js";
import { toRow, toDateTime, EVENT_TYPES } from "../../ingest/transform.js";
import { archiveUrl, parseLine, splitLines } from "../../ingest/source.js";
import * as E from "../fixtures/gharchive-events.js";

const FT = "2026-02-10 15:00:00";

describe("hours", () => {
  test("parseHour accepts dates, hours and Date objects, truncated to the UTC hour", () => {
    assert.equal(fileTime(parseHour("2026-02-10")), "2026-02-10 00:00:00");
    assert.equal(fileTime(parseHour("2026-02-10T7")), "2026-02-10 07:00:00");
    assert.equal(fileTime(parseHour("2026-02-10 15:00:00")), FT);
    assert.equal(fileTime(parseHour(new Date("2026-02-10T15:59:59.999Z"))), FT);
  });

  test("parseHour rejects anything that is not a real date and hour", () => {
    for (const bad of ["yesterday", "2026-02-30", "2026-02-10T24", "", "2026-2-1"])
      assert.throws(() => parseHour(bad), RangeError, bad);
    assert.throws(() => parseHour(new Date("nope")), RangeError);
  });

  test("archive names use GH Archive's unpadded hour", () => {
    assert.equal(archiveName(parseHour("2026-02-10T05")), "2026-02-10-5");
    assert.equal(archiveName(parseHour("2026-02-10T15")), "2026-02-10-15");
    assert.equal(
      archiveUrl("https://data.gharchive.org/", parseHour("2026-01-01")),
      "https://data.gharchive.org/2026-01-01-0.json.gz"
    );
  });

  test("hourRange is half-open and crosses days", () => {
    const r = hourRange(parseHour("2026-02-28T22"), parseHour("2026-03-01T01")).map(fileTime);
    assert.deepEqual(r, ["2026-02-28 22:00:00", "2026-02-28 23:00:00", "2026-03-01 00:00:00"]);
    assert.deepEqual(hourRange(parseHour("2026-01-01"), parseHour("2026-01-01")), []);
  });

  test("missingHours and spans report holes as readable ranges", () => {
    const from = parseHour("2026-02-10T00");
    const done = ["2026-02-10 00:00:00", "2026-02-10 03:00:00"];
    const missing = missingHours(from, addHours(from, 6), done);
    assert.deepEqual(missing.map(fileTime), [
      "2026-02-10 01:00:00",
      "2026-02-10 02:00:00",
      "2026-02-10 04:00:00",
      "2026-02-10 05:00:00",
    ]);
    assert.deepEqual(
      spans(missing).map(([a, b]) => [fileTime(a), fileTime(b)]),
      [
        ["2026-02-10 01:00:00", "2026-02-10 03:00:00"],
        ["2026-02-10 04:00:00", "2026-02-10 06:00:00"],
      ]
    );
    assert.deepEqual(spans([]), []);
  });
});

describe("transform", () => {
  test("toDateTime converts ISO timestamps and defaults to the epoch", () => {
    assert.equal(toDateTime("2026-02-10T15:04:05Z"), "2026-02-10 15:04:05");
    assert.equal(toDateTime(null), "1970-01-01 00:00:00");
    assert.equal(toDateTime("soon"), "1970-01-01 00:00:00");
  });

  test("a star keeps who, where and when", () => {
    const row = toRow(E.watch, FT);
    assert.equal(row.file_time, FT);
    assert.equal(row.event_type, "WatchEvent");
    assert.equal(row.actor_login, "ana-dev");
    assert.equal(row.repo_name, "example/app");
    assert.equal(row.created_at, "2026-02-10 15:04:05");
    assert.equal(row.updated_at, row.created_at);
    assert.equal(row.action, "started");
    assert.equal(row.number, 0);
    assert.deepEqual(row.labels, []);
  });

  test("a legacy merged pull request keeps its full details", () => {
    const row = toRow(E.prMergedLegacy, FT);
    assert.equal(row.action, "closed");
    assert.equal(row.number, 42);
    assert.equal(row.title, "Fix cache invalidation");
    assert.deepEqual(row.labels, ["bug", "cache"]);
    assert.equal(row.state, "closed");
    assert.equal(row.merged, 1);
    assert.equal(row.merged_at, "2025-06-02 09:00:00");
    assert.equal(row.merged_by, "ben-maintainer");
    assert.equal(row.author_association, "MEMBER");
    assert.deepEqual(
      [row.comments, row.review_comments, row.commits, row.additions, row.deletions, row.changed_files],
      [3, 5, 2, 120, 40, 6]
    );
  });

  test("a trimmed merged pull request is still recognisable as merged", () => {
    const row = toRow(E.prMergedTrimmed, FT);
    assert.equal(row.action, "merged");
    assert.equal(row.merged, 1);
    assert.equal(row.number, 43);
    assert.equal(row.title, "");
    assert.equal(row.merged_at, "1970-01-01 00:00:00");
  });

  test("issues, reviews, pushes and releases map their specific fields", () => {
    const issue = toRow(E.issueOpened, FT);
    assert.equal(issue.title, "Crash on start");
    assert.equal(issue.state, "open");
    assert.equal(issue.author_association, "NONE", "associations outside the column's set become NONE");
    assert.equal(issue.closed_at, "1970-01-01 00:00:00");

    const rev = toRow(E.review, FT);
    assert.equal(rev.review_state, "approved");
    assert.equal(rev.author_association, "COLLABORATOR");
    assert.equal(rev.number, 43);

    assert.equal(toRow(E.pushTrimmed, FT).push_size, 0);
    assert.deepEqual([toRow(E.pushLegacy, FT).push_size, toRow(E.pushLegacy, FT).push_distinct_size], [3, 2]);
    assert.equal(toRow(E.release, FT).release_tag_name, "v2.1.0");
  });

  test("values outside the column types are clamped or defaulted", () => {
    const odd = structuredClone(E.prMergedLegacy);
    Object.assign(odd.payload.pull_request, { additions: -5, deletions: 1e12, commits: "7", state: "draft" });
    odd.payload.action = "converted_to_draft";
    const row = toRow(odd, FT);
    assert.equal(row.additions, 0);
    assert.equal(row.deletions, 4_294_967_295);
    assert.equal(row.commits, 7);
    assert.equal(row.state, "none");
    assert.equal(row.action, "none");
  });

  test("events that cannot be stored are dropped", () => {
    assert.equal(toRow(null, FT), null);
    assert.equal(toRow({ ...E.watch, type: "BrandNewEvent" }, FT), null);
    assert.equal(toRow({ ...E.watch, created_at: undefined }, FT), null);
    assert.ok(toRow({ ...E.watch, payload: null }, FT), "a missing payload is fine");
  });

  test("events with an empty actor or repository are kept, as in the source", () => {
    assert.equal(toRow({ ...E.watch, repo: {} }, FT).repo_name, "");
    assert.equal(toRow({ ...E.watch, actor: null }, FT).actor_login, "");
  });

  test("every row has every column of github_events and nothing else", () => {
    const columns = [
      "file_time",
      "event_type",
      "actor_login",
      "repo_name",
      "created_at",
      "updated_at",
      "action",
      "number",
      "title",
      "labels",
      "state",
      "comments",
      "author_association",
      "closed_at",
      "merged_at",
      "merged",
      "merged_by",
      "review_comments",
      "commits",
      "additions",
      "deletions",
      "changed_files",
      "push_size",
      "push_distinct_size",
      "release_tag_name",
      "review_state",
    ];
    for (const e of E.ALL) assert.deepEqual(Object.keys(toRow(e, FT)).sort(), [...columns].sort(), e.type);
    assert.equal(EVENT_TYPES.size, 23, "matches the Enum8 in clickhouse/schema.sql");
  });
});

describe("archive lines", () => {
  test("lines split on newlines only, so carriage returns inside events survive", async () => {
    async function* chunks() {
      yield Buffer.from('{"a":"x\ry"}\n{"b":');
      yield Buffer.from("1}\n\n");
      yield Buffer.from([0xe2, 0x82]); // a euro sign split across chunks
      yield Buffer.from([0xac]);
    }
    const lines = [];
    for await (const l of splitLines(chunks())) lines.push(l);
    assert.deepEqual(lines, ['{"a":"x\ry"}', '{"b":1}', "", "\u20ac"]);
  });

  test("raw control characters inside strings are tolerated", () => {
    assert.deepEqual(parseLine('{"body":"one\rtwo\tthree"}'), { event: { body: "one\rtwo\tthree" } });
    assert.deepEqual(parseLine("{not json"), { malformed: true });
  });
});
