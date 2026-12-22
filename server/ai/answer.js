// Question in, checked answer out: writes the query, runs it, and has a rejected query corrected once.
// The Ask endpoint and the accuracy evaluation (scripts/evaluate.js) both use this.
import { ClickHouseError, query } from "../clickhouse.js";
import { guardSql, SqlGuardError } from "../sqlGuard.js";
import { correctSql, questionToSql } from "./index.js";

// Unreachable, over quota (201), too many queries (202), or a 5xx: nothing a better query would change.
const SERVER_TROUBLE = /^(UNREACHABLE|201|202|5\d\d)$/;
const runQuery = (sql) => query(sql, {}, { cache: true });

async function attempt(plan, run) {
  const t0 = Date.now();
  try {
    const result = await run(guardSql(plan.sql));
    return { result: { ...result, wallMs: Date.now() - t0 }, error: null, retry: false };
  } catch (err) {
    if (!(err instanceof SqlGuardError || err instanceof ClickHouseError)) throw err;
    return { result: null, error: err.message, retry: !SERVER_TROUBLE.test(err.code ?? "") };
  }
}

/** Answers a question for data that finishes at `end`. `run` executes guarded SQL. */
export async function answerQuestion(question, end, run = runQuery) {
  const plan = await questionToSql(question, end);
  const first = await attempt(plan, run);
  let answer = { ...plan, corrected: null, result: first.result, error: first.error };
  if (first.retry && plan.mode === "model") {
    const better = await correctSql(question, end, plan, first.error);
    if (better) {
      const { result, error } = await attempt(better, run);
      answer = { ...better, notice: null, corrected: { sql: plan.sql, error: first.error }, result, error };
    }
  }
  return { question, ...answer };
}
