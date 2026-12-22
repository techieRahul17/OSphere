import { test } from "node:test";
import assert from "node:assert/strict";
import {
  planChart,
  isNumericType,
  isTemporalType,
  describeChart,
  durationAt,
  durationAxis,
  alignByAge,
} from "../../web/js/chartplan.js";

const meta = (...pairs) => pairs.map(([name, type]) => ({ name, type }));

test("type detection", () => {
  for (const t of ["UInt64", "Int32", "Float64", "Decimal(18, 2)", "Nullable(UInt8)"]) assert.ok(isNumericType(t), t);
  for (const t of ["String", "LowCardinality(String)", "Date", "Enum8('a' = 1)"]) assert.ok(!isNumericType(t), t);
  for (const t of ["Date", "Date32", "DateTime", "DateTime64(3)", "Nullable(DateTime)"])
    assert.ok(isTemporalType(t), t);
  assert.ok(!isTemporalType("String"));
  assert.ok(!isNumericType(undefined));
});

test("time series become a line chart", () => {
  const p = planChart([{ day: "2026-01-01", stars: 3 }], meta(["day", "Date"], ["stars", "UInt64"]));
  assert.deepEqual(p, { kind: "line", x: "day", ys: ["stars"] });
});

test("categories become a bar chart with up to three series", () => {
  const p = planChart(
    [{ repo: "a/b", a: 1, b: 2, c: 3, d: 4 }],
    meta(["repo", "String"], ["a", "UInt64"], ["b", "UInt64"], ["c", "UInt64"], ["d", "UInt64"])
  );
  assert.deepEqual(p, { kind: "bar", x: "repo", ys: ["a", "b", "c"] });
});

test("a single value is shown as a number", () => {
  assert.deepEqual(planChart([{ total: 5 }], meta(["total", "UInt64"])), { kind: "number", ys: ["total"] });
});

test("results that cannot be charted fall back to a table", () => {
  assert.equal(planChart([], meta(["a", "UInt64"])).kind, "table");
  assert.equal(planChart(null, null).kind, "table");
  assert.equal(planChart([{ a: "x", b: "y" }], meta(["a", "String"], ["b", "String"])).kind, "table");
  assert.equal(planChart([{ a: "x" }, { a: "y" }], meta(["a", "String"])).kind, "table");
});

test("a valid hint is followed, an invalid one is ignored", () => {
  const m = meta(["repo", "String"], ["stars", "UInt64"], ["forks", "UInt64"]);
  const rows = [{ repo: "a/b", stars: 1, forks: 2 }];
  assert.deepEqual(planChart(rows, m, { type: "line", x: "repo", y: "forks" }), {
    kind: "line",
    x: "repo",
    ys: ["forks"],
  });
  assert.deepEqual(planChart(rows, m, { type: "bar", x: "missing", y: "repo" }), {
    kind: "bar",
    x: "repo",
    ys: ["stars", "forks"],
  });
  assert.equal(planChart(rows, m, { type: "table" }).kind, "table");
});

test("describeChart summarises each chart kind in one sentence", () => {
  assert.equal(
    describeChart("line", { x: ["2025-01", "2025-02"], series: [{ name: "Stars", data: [10, 4] }] }),
    "Line chart from 2025-01 to 2025-02. Stars ends at 4 (peak 10)."
  );
  assert.equal(
    describeChart("bar", { x: ["a/b", "c/d"], series: [{ name: "stars", data: [3, 1200] }] }),
    "Bar chart of stars for 2 items. Highest: c/d with 1,200."
  );
  assert.match(
    describeChart("bar", {
      x: ["x", "y"],
      series: [
        { name: "opened", data: [1, 2] },
        { name: "closed", data: [2, 1] },
      ],
    }),
    /^Bar chart of opened, closed for 2 categories/
  );
  assert.equal(
    describeChart("stars", [
      { month: "2024-01-01", stars: 5, total: 5 },
      { month: "2024-02-01", stars: 9, total: 14 },
    ]),
    "Star history from 2024-01 to 2024-02: 14 stars in total; the busiest month was 2024-02 with 9 new stars."
  );
  assert.equal(
    describeChart("heatmap", [
      [9, 0, 3],
      [14, 2, 40],
    ]),
    "Heatmap of activity by weekday and hour in UTC. The busiest slot is Wednesday at 14:00 with 40 contributions."
  );
  assert.equal(
    describeChart("donut", [
      { name: "Push", value: 3 },
      { name: "Issues", value: 1 },
    ]),
    "Breakdown: Push 75%, Issues 25%."
  );
});

test("describeChart handles empty data without throwing", () => {
  assert.equal(describeChart("line", { x: [], series: [] }), "Chart: no data.");
  assert.equal(describeChart("stars", []), "Star history: no stars yet.");
  assert.equal(describeChart("heatmap", []), "Activity heatmap: no activity.");
  assert.equal(describeChart("donut", []), "Breakdown: no data.");
  assert.equal(describeChart("bar", undefined), "Chart: no data.");
});

test("the duration axis encloses the data between round ticks", () => {
  const labels = (hours) => durationAxis(hours).ticks.map((t) => t.label);
  assert.deepEqual(labels([5, null, 200]), ["1 hour", "1 day", "1 week", "1 month"]);
  assert.deepEqual(labels([0, 0]), ["1 min", "10 min"]);
  assert.deepEqual(labels([24, 24]), ["1 day", "1 week"]);
  assert.equal(labels([1e6]).at(-1), "10 years");
  const { min, max } = durationAxis([5, 200]);
  assert.ok(min <= durationAt(5) && durationAt(200) <= max);
  assert.equal(durationAt(null), null);
  assert.ok(Number.isFinite(durationAt(0)));
});

test("aligning by age starts every series at its first star and keeps calendar gaps", () => {
  const months = ["2024-11-01", "2024-12-01", "2025-02-01", "2025-03-01"]; // January has no stars anywhere
  const { x, series } = alignByAge(months, [
    { repo: "a/old", cumulative: [5, 8, 9, 12] },
    { repo: "b/new", cumulative: [0, 0, 3, 7] },
    { repo: "c/none", cumulative: [0, 0, 0, 0] },
  ]);
  assert.deepEqual(x, ["Month 1", "Month 2", "Month 3", "Month 4", "Month 5"]);
  assert.deepEqual(series[0], { repo: "a/old", from: "2024-11-01", data: [5, 8, 8, 9, 12] });
  assert.deepEqual(series[1], { repo: "b/new", from: "2025-02-01", data: [3, 7, null, null, null] });
  assert.equal(series[2].from, null);
});
