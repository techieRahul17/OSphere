import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { HEALTH_PARTS, healthScore, scaleScore } from "../../server/health.js";
import { healthParams, readableSql, HEALTH_INPUTS } from "../../server/queries.js";
import { guardSql } from "../../server/sqlGuard.js";

const typical = {
  reviewed: 100,
  review_hours: 1,
  merged_rated: 97,
  closed_rated: 3,
  people: 12,
  people_before: 10,
  merged: 97,
  bus_factor: 5,
  release_days: 36,
  release_days_before: 0,
};

test("a scale gives 0 at its zero, 100 at its full mark, and never leaves that range", () => {
  for (const part of HEALTH_PARTS) {
    assert.equal(scaleScore(part.zero, part), 0, part.id);
    assert.equal(scaleScore(part.full, part), 100, part.id);
    const step = part.full - part.zero;
    assert.equal(scaleScore(part.full + step, part), 100, part.id);
    assert.equal(scaleScore(Math.max(0, part.zero - step), part), 0, part.id);
  }
});

test("reviews within seconds score 100 and a year without releases scores 0", () => {
  const [review, , , , releases] = HEALTH_PARTS;
  assert.equal(scaleScore(0, review), 100);
  assert.equal(scaleScore(0, releases), 0);
});

test("all parts weigh the same", () => {
  assert.equal(healthScore(typical).score, 100);
  // One part at 0 takes away a fifth, whichever part it is.
  for (const worst of [{ review_hours: 60 }, { people: 4 }, { bus_factor: 1 }, { release_days: 1 }])
    assert.equal(healthScore({ ...typical, ...worst }).score, 80, JSON.stringify(worst));
});

test("a part without enough data is left out, not counted as 0", () => {
  const { score, parts } = healthScore({ ...typical, reviewed: 19, release_days: 0 });
  assert.equal(score, 100);
  assert.deepEqual(
    parts.filter((p) => p.score === null).map((p) => p.id),
    ["review", "releases"]
  );
});

test("a repository that stopped releasing scores 0 for releases", () => {
  const { parts } = healthScore({ ...typical, release_days: 0, release_days_before: 4 });
  assert.equal(parts.at(-1).score, 0);
});

test("fewer than three parts, or a repository that does not merge on GitHub, gets no score and a reason", () => {
  const few = healthScore({ ...typical, reviewed: 0, people_before: 0, release_days: 0 });
  assert.deepEqual([few.score, few.reason], [null, "few_parts"]);
  const mirror = healthScore({ ...typical, merged: 19 });
  assert.deepEqual([mirror.score, mirror.reason], [null, "few_merges"]);
  assert.ok(mirror.parts.every((p) => p.score === null));
});

test("windows cover the last 365 days and the 365 before them", () => {
  const p = healthParams(["a/b"], "2026-03-01 00:00:00");
  assert.equal(p.from, "2025-03-01 00:00:00");
  assert.equal(p.before, "2024-03-01 00:00:00");
});

test("the published query has its values written in and is accepted by the SQL page", () => {
  const sql = readableSql(HEALTH_INPUTS, healthParams(["a/b"], "2026-03-01 00:00:00"));
  assert.doesNotMatch(sql, /[{}]/);
  assert.match(sql, /created_at < toDateTime\('2026-03-01 00:00:00'\)/);
  assert.doesNotThrow(() => guardSql(sql));
});

test("the documented scales are the ones in use", async () => {
  const doc = await readFile(new URL("../../docs/health-score.md", import.meta.url), "utf8");
  for (const { id, scale, zero, full, min } of HEALTH_PARTS)
    assert.match(
      doc,
      new RegExp(`\\| \\x60${id}\\x60 +\\| ${zero} +\\| ${full} +\\| ${scale} +\\| ${min} +\\|`),
      `${id} in docs/health-score.md`
    );
});
