import { test } from "node:test";
import assert from "node:assert/strict";
import { MERGE_GAP, mergeGapNote, chartMarks } from "../../web/js/datanotes.js";
import { MERGE_GAP as SERVER_GAP } from "../../server/queries.js";

test("the web and the server agree on the merge gap", () => {
  assert.deepEqual(MERGE_GAP, SERVER_GAP);
});

test("mergeGapNote explains the gap only when a chart covers it", () => {
  assert.match(mergeGapNote(["2025-09", "2025-10", "2025-11"]), /no merge data from 9 October to 1 December 2025/);
  assert.match(mergeGapNote(["2025-12-01"]), /merge data/, "December contains the last gap day");
  assert.equal(mergeGapNote(["2025-08", "2025-09"]), "");
  assert.equal(mergeGapNote(["2026-01", "2026-02"]), "");
  assert.equal(mergeGapNote([]), "");
});

test("chartMarks shades closed periods and draws a line where an open change began", () => {
  const weeks = [
    "2025-09-29",
    "2025-10-06",
    "2025-10-13",
    "2025-11-24",
    "2025-12-01",
    "2025-12-08",
    "2026-02-23",
    "2026-03-02",
  ];
  const notes = [
    { from: "2025-10-09", to: null, affects: "columns", title: "Trimmed payloads" },
    { from: "2025-10-09", to: "2025-12-02", affects: "counts", title: "No merge data" },
    { from: "2026-03-01", to: null, affects: "counts", title: "Thinner event feed" },
  ];
  assert.deepEqual(chartMarks(weeks, notes), {
    areas: [{ start: "2025-10-06", end: "2025-12-01", label: "No merge data" }],
    lines: [{ at: "2026-02-23", label: "Thinner event feed" }],
  });
});

test("chartMarks leaves out changes outside the chart", () => {
  const notes = [
    { from: "2020-01-01", to: "2020-02-01", affects: "counts", title: "Old" },
    { from: "2019-01-01", to: null, affects: "counts", title: "Before the chart" },
  ];
  assert.deepEqual(chartMarks(["2026-01-05", "2026-01-12"], notes), { areas: [], lines: [] });
  assert.deepEqual(chartMarks([], notes), { areas: [], lines: [] });
});
