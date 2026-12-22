import { test } from "node:test";
import assert from "node:assert/strict";
import { judgeDay, median, checkCoverage } from "../../ingest/monitor.js";
import { parseHour } from "../../ingest/hours.js";

const DAY = "2026-02-28";
const baseline = (type, events, days = 28) =>
  Array.from({ length: days }, (_, i) => ({
    day: new Date(Date.UTC(2026, 1, 28 - days + i)).toISOString().slice(0, 10),
    type,
    events,
  }));

test("median handles odd, even and empty lists without reordering its input", () => {
  const values = [9, 1, 5];
  assert.equal(median(values), 5);
  assert.deepEqual(values, [9, 1, 5]);
  assert.equal(median([1, 3]), 2);
  assert.equal(median([]), 0);
});

test("a normal day is ok, and one bad baseline day does not change that", () => {
  const rows = [...baseline("WatchEvent", 80_000), { day: DAY, type: "WatchEvent", events: 60_000 }];
  rows[3].events = 0;
  assert.equal(judgeDay(rows, DAY).status, "ok");
});

test("a drop in one type is reported even when a larger type hides it in the total", () => {
  const rows = [
    ...baseline("PushEvent", 2_000_000),
    ...baseline("WatchEvent", 80_000),
    { day: DAY, type: "PushEvent", events: 2_400_000 },
    { day: DAY, type: "WatchEvent", events: 20_000 },
  ];
  const r = judgeDay(rows, DAY);
  assert.equal(r.status, "low");
  assert.deepEqual(
    r.types.filter((t) => t.low),
    [{ type: "WatchEvent", events: 20_000, baseline: 80_000, ratio: 0.25, low: true }]
  );
});

test("a type that vanished, or a day with no rows at all, counts as zero", () => {
  const r = judgeDay(baseline("ForkEvent", 5_000), DAY);
  assert.equal(r.status, "low");
  assert.equal(r.types[0].events, 0);
});

test("exactly half of the baseline is still ok; rare types are not judged", () => {
  const rows = [
    ...baseline("IssuesEvent", 1_000),
    ...baseline("GollumEvent", 100),
    { day: DAY, type: "IssuesEvent", events: 500 },
  ];
  const r = judgeDay(rows, DAY);
  assert.equal(r.status, "ok");
  assert.deepEqual(
    r.types.map((t) => t.type),
    ["IssuesEvent"]
  );
});

test("too little history gives no verdict instead of a false all-clear", () => {
  assert.equal(judgeDay([], DAY).status, "unknown");
  assert.equal(
    judgeDay([...baseline("WatchEvent", 80_000, 5), { day: DAY, type: "WatchEvent", events: 80_000 }], DAY).status,
    "unknown"
  );
});

test("the query covers the day and exactly 28 days before it", async () => {
  let params;
  const writer = { select: async (sql, p) => ((params = p), []) };
  await checkCoverage(writer, parseHour(DAY));
  assert.deepEqual(params, { from: "2026-01-31 00:00:00", to: "2026-03-01 00:00:00" });
});
