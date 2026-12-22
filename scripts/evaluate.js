// Measures how often the assistant is right: runs each reference question, runs its reference query, compares results.
// Usage: npm run eval -- [--assistant rules|model] [--data seeded|source] [--set all|main|held-out]
//                        [--only <id prefix>] [--min <percent>] [--failures] [--json <file>]
// See docs/evaluation.md. The model is billed per question; the rules are free.
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { values: opt } = parseArgs({
  options: {
    assistant: { type: "string", default: "rules" },
    data: { type: "string", default: "seeded" },
    set: { type: "string", default: "all" },
    only: { type: "string", default: "" },
    min: { type: "string" },
    failures: { type: "boolean", default: false },
    json: { type: "string" },
    concurrency: { type: "string", default: "4" },
  },
});
const oneOf = (name, allowed) => {
  if (!allowed.includes(opt[name])) {
    console.error(`--${name} must be one of: ${allowed.join(", ")}`);
    process.exit(2);
  }
};
oneOf("assistant", ["rules", "model"]);
oneOf("data", ["seeded", "source"]);
oneOf("set", ["all", "main", "held-out"]);

// The server reads its configuration at import.
process.env.OSPHERE_AI = opt.assistant === "model" ? "on" : "off";
const { config } = await import("../server/config.js");
const { query } = await import("../server/clickhouse.js");
const { answerQuestion } = await import("../server/ai/answer.js");
const { aiStatus } = await import("../server/ai/index.js");
const { referenceQuestions } = await import("../eval/questions.js");
const { heldOutQuestions } = await import("../eval/held-out.js");
const { onSeed } = await import("../eval/seed.js");
const { judge } = await import("../eval/compare.js");

const end = "2026-03-01 00:00:00"; // fixed, so the expected results never move
const run = (sql) => query(opt.data === "seeded" ? onSeed(sql, end) : sql);
const questions = [
  ...(opt.set === "held-out" ? [] : referenceQuestions(end)),
  ...(opt.set === "main" ? [] : heldOutQuestions(end)),
].filter((q) => q.id.startsWith(opt.only));
if (!questions.length) {
  console.error("No question matches.");
  process.exit(2);
}

async function evaluate(q) {
  const references = [];
  for (const sql of q.sql ? [q.sql, ...(q.accept ?? [])] : []) references.push((await run(sql)).data);
  const answer = await answerQuestion(q.question, end, run);
  // Falling back to the rules would measure the wrong thing.
  if (opt.assistant === "model" && answer.mode !== "model")
    throw new Error(`The model did not answer: ${answer.notice ?? aiStatus().reason}`);
  return { ...q, problem: judge(q, answer, references), answer };
}

const results = [];
const queue = questions.map((q, i) => [i, q]);
await Promise.all(
  Array.from({ length: Math.max(1, Number(opt.concurrency) || 1) }, async () => {
    for (let next; (next = queue.shift());) results[next[0]] = await evaluate(next[1]);
  })
);

const right = (list) => list.filter((r) => !r.problem).length;
const pct = (list) => (list.length ? (100 * right(list)) / list.length : 0);
const line = (name, list) =>
  console.log(
    `${name.padEnd(18)} ${String(right(list)).padStart(3)} of ${String(list.length).padStart(3)}  ${pct(list).toFixed(1).padStart(5)}%`
  );

console.log(`Assistant: ${opt.assistant === "model" ? config.ai.model : "built-in rules"}. Data: ${opt.data}.\n`);
for (const group of new Set(results.map((r) => r.id.replace(/-\d+$/, ""))))
  line(
    group,
    results.filter((r) => r.id.replace(/-\d+$/, "") === group)
  );
const heldOut = results.filter((r) => r.id.startsWith("held-"));
console.log("");
if (heldOut.length && heldOut.length < results.length) {
  line(
    "Main set",
    results.filter((r) => !r.id.startsWith("held-"))
  );
  line("Held-out set", heldOut);
}
line("All", results);
const corrected = results.filter((r) => r.answer.corrected);
if (corrected.length) console.log(`Corrected after an error: ${corrected.length}, ${right(corrected)} of them right.`);

if (opt.failures)
  for (const r of results.filter((x) => x.problem)) console.log(`\n${r.id}  ${r.question}\n  ${r.problem}`);
if (opt.json)
  writeFileSync(
    opt.json,
    JSON.stringify(
      results.map(({ id, question, problem, answer }) => ({ id, question, problem, sql: answer.sql })),
      null,
      2
    )
  );
if (opt.min && pct(results) < Number(opt.min)) {
  console.error(`\nAccuracy ${pct(results).toFixed(1)}% is below the required ${opt.min}%.`);
  process.exitCode = 1;
}
