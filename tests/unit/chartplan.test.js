import { test } from "node:test";
import assert from "node:assert/strict";
import { planChart, isNumericType, isTemporalType } from "../../web/js/chartplan.js";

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
