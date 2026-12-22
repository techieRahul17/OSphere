import { test } from "node:test";
import assert from "node:assert/strict";
import { DIAL, dialData, dialSvg, dialText, hourLabel, polar, sector } from "../../web/js/dial.js";

const TYPES = [
  ["WatchEvent", "Stars", "#f2b33d"],
  ["ForkEvent", "Forks", "#e0707c"],
];
const SERIES = [
  { t: "2026-02-28 00:00:00", type: "WatchEvent", c: 10 },
  { t: "2026-02-28 00:00:00", type: "ForkEvent", c: 5 },
  { t: "2026-02-28 23:00:00", type: "WatchEvent", c: 30 },
  { t: "2026-02-28 23:00:00", type: "PushEvent", c: 999 },
];

test("hours run clockwise from the top", () => {
  const c = DIAL.size / 2;
  assert.deepEqual(polar(0, 100), [c, c - 100]);
  assert.deepEqual(polar(90, 100), [c + 100, c]);
  assert.match(sector(0, 15, 50, 100), /^M220 120A100 100 0 0 1 .*Z$/);
});

test("events are grouped by clock hour and types that are not shown are left out", () => {
  const d = dialData(SERIES, TYPES);
  assert.equal(d.hours.length, 24);
  assert.deepEqual(d.hours[0], { hour: 0, total: 15, values: [10, 5] });
  assert.equal(d.hours[12].total, 0);
  assert.deepEqual(d.totals, [40, 5]);
  assert.equal(d.total, 45);
});

test("the same clock hour on two days is added up, and an empty series is all zeros", () => {
  const twice = [SERIES[0], { ...SERIES[0], t: "2026-03-01 00:00:00" }];
  assert.equal(dialData(twice, TYPES).hours[0].total, 20);
  const empty = dialData([], TYPES);
  assert.equal(empty.total, 0);
  assert.doesNotMatch(dialSvg(empty, TYPES), /NaN|Infinity/);
});

test("the drawing has one group per hour and never leaves the ring", () => {
  const svg = dialSvg(dialData(SERIES, TYPES), TYPES);
  assert.equal(svg.match(/class="dial-hour"/g).length, 24);
  assert.equal(svg.match(/fill="#f2b33d"/g).length, 2);
  // The busiest hour reaches exactly the outer radius.
  assert.ok(svg.includes(`A${DIAL.outer} ${DIAL.outer} `));
  assert.doesNotMatch(svg, /NaN/);
});

test("the spoken text names the hour, including the one that ends at midnight", () => {
  const d = dialData(SERIES, TYPES);
  assert.equal(hourLabel(23), "23:00 to 00:00 UTC");
  assert.equal(dialText(d, 23, TYPES), "23:00 to 00:00 UTC: 30 events. Stars 30, Forks 0.");
  assert.equal(dialText(d, null, TYPES), "All 24 hours: 45 events. Stars 40, Forks 5.");
});
