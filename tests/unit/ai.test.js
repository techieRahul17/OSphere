// The assistant with the model turned off: every feature must still work through the built-in rules.
import { test, before } from "node:test";
import assert from "node:assert/strict";

let AI;
before(async () => {
  process.env.OSPHERE_AI = "off";
  AI = await import("../../server/ai/index.js");
});

test("status reports that the model is off and why", () => {
  const s = AI.aiStatus();
  assert.equal(s.enabled, false);
  assert.match(s.reason, /OSPHERE_AI=off/);
  assert.equal(typeof s.model, "string");
});

test("questions are answered by rules, without a notice", async () => {
  const r = await AI.questionToSql("Top contributors to facebook/react", "2026-03-01 00:00:00");
  assert.equal(r.mode, "rules");
  assert.equal(r.notice, null);
  assert.match(r.sql, /repo_name = 'facebook\/react'/);
  assert.deepEqual(Object.keys(r.chart).sort(), ["type", "x", "y"]);
});

test("summaries are written by rules", async () => {
  const r = await AI.repoBrief({ stars: 10, stars_30d: 2, stars_prev_30d: 1, contributors_30d: 9 });
  assert.equal(r.mode, "rules");
  assert.match(r.markdown, /^\*\*Momentum\.\*\*/);
});

test("the structured-output schema matches what the app reads", () => {
  assert.deepEqual(AI.SQL_SCHEMA.required, ["title", "sql", "explanation", "chart"]);
  assert.equal(AI.SQL_SCHEMA.additionalProperties, false);
  assert.deepEqual(AI.SQL_SCHEMA.properties.chart.properties.type.enum, ["line", "bar", "table", "number"]);
});

test("the system prompt pins the data window and the known data caveats", () => {
  const p = AI.sqlSystemPrompt("2026-03-01 00:00:00");
  assert.match(p, /2026-03-01 00:00:00/);
  assert.match(p, /merged_at/, "explains the merged flag gap");
  assert.match(p, /action = 'merged'/, "knows the 2025 merge format");
  assert.match(p, /2025-10-09 to 2025-12-01/, "knows the period without merge data");
  assert.match(p, /github_events/);
});
