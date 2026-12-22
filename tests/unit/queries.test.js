import { test } from "node:test";
import assert from "node:assert/strict";
import { dateRange, monthsBefore, rankAmong } from "../../server/queries.js";

test("dateRange lists every UTC day in a window ending at midnight", () => {
  assert.deepEqual(dateRange("2026-03-01 00:00:00", 3), ["2026-02-26", "2026-02-27", "2026-02-28"]);
  assert.equal(dateRange("2026-03-01 00:00:00", 30).length, 30);
});

test("dateRange includes the partial first and last day of an unaligned window", () => {
  assert.deepEqual(dateRange("2026-12-16 13:45:10", 1), ["2026-12-15", "2026-12-16"]);
});

test("dateRange crosses month and year boundaries", () => {
  assert.deepEqual(dateRange("2026-01-02 00:00:00", 3), ["2025-12-30", "2025-12-31", "2026-01-01"]);
});

test("monthsBefore ends with the last month that has data", () => {
  assert.deepEqual(monthsBefore("2026-03-01 00:00:00", 3), ["2025-12-01", "2026-01-01", "2026-02-01"]);
  assert.deepEqual(monthsBefore("2026-03-15 10:00:00", 2), ["2026-02-01", "2026-03-01"]);
});

test("rankAmong puts a value between its peers and treats missing ones as zero", () => {
  assert.deepEqual(rankAmong(5, [1, 5, 9], 4), { value: 5, median: 3, percentile: 63 });
  assert.deepEqual(rankAmong(0, [], 2), { value: 0, median: 0, percentile: 50 });
});
