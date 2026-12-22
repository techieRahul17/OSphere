// The assistant with a model configured. The Anthropic SDK is pointed at a local mock of the Messages API
// (ANTHROPIC_BASE_URL), so the real request-building and fallback code runs without credentials or network.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startApp } from "../helpers/app.js";
import { mock } from "../helpers/mock-clickhouse.js";

const api = { mode: "sql", requests: [] };

function message(text, stop_reason = "end_turn") {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content: text === null ? [] : [{ type: "text", text }],
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
  };
}

const sqlAnswer = (sql) =>
  JSON.stringify({
    title: "Stars",
    sql,
    explanation: "Stars per repository.",
    chart: { type: "bar", x: "repo", y: "stars" },
  });
const lastPrompt = () => api.requests.at(-1).body.messages[0].content;

const replies = {
  sql: () => [
    200,
    message(
      JSON.stringify({
        title: "Stars",
        sql: "SELECT repo_name AS repo, count() AS stars FROM github_events GROUP BY repo",
        explanation: "Stars per repository.",
        chart: { type: "bar", x: "repo", y: "stars" },
      })
    ),
  ],
  unsafe: () => [
    200,
    message(
      JSON.stringify({
        title: "Oops",
        sql: "DROP TABLE github_events",
        explanation: "x",
        chart: { type: "table", x: "", y: "" },
      })
    ),
  ],
  rejected: () => [200, message(sqlAnswer("SELECT nope FROM github_events"))],
  // Wrong at first, right once it has seen the error.
  corrects: () => [
    200,
    message(
      sqlAnswer(
        /was rejected/.test(lastPrompt())
          ? "SELECT repo_name AS repo, count() AS stars FROM github_events GROUP BY repo"
          : "SELECT nope FROM github_events"
      )
    ),
  ],
  refusesToCorrect: () => (/was rejected/.test(lastPrompt()) ? [200, message(null, "refusal")] : replies.rejected()),
  brief: () => [
    200,
    message("**Momentum.** Up.\n\n**Community.** Busy.\n\n**Delivery.** Fast.\n\n**Watch.** Nothing."),
  ],
  refusal: () => [200, message(null, "refusal")],
  empty: () => [200, message("   ")],
  badRequest: () => [
    400,
    { type: "error", error: { type: "invalid_request_error", message: "max_tokens is too large" } },
  ],
  unauthorized: () => [401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }],
};

let anthropic;
let app;
before(async () => {
  anthropic = http.createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    if (req.url.startsWith("/v1/models")) {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(
        JSON.stringify({
          data: [{ id: "claude-opus-5-5", type: "model", display_name: "Claude", created_at: "2026-01-01T00:00:00Z" }],
          has_more: false,
          first_id: "claude-opus-5-5",
          last_id: "claude-opus-5-5",
        })
      );
    }
    api.requests.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
    const [status, payload] = replies[api.mode]();
    res.writeHead(status, { "Content-Type": "application/json", "request-id": "req_test" });
    res.end(JSON.stringify(payload));
  });
  await new Promise((r) => anthropic.listen(0, "127.0.0.1", r));
  app = await startApp({
    OSPHERE_AI: "on",
    ANTHROPIC_API_KEY: "test-key",
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${anthropic.address().port}`,
    OSPHERE_AI_EFFORT: "low",
  });
});
after(async () => {
  await app.close();
  anthropic.closeAllConnections();
  await new Promise((r) => anthropic.close(r));
});

const ask = async (question = "Which repositories have the most stars?") =>
  (await app.post("/api/ask", { question })).json();

test("health reports the model as connected", async () => {
  const body = await (await app.get("/api/health")).json();
  assert.equal(body.ai.enabled, true);
  assert.equal(body.ai.model, "claude-opus-5-5");
  assert.equal(body.ai.reason, null);
});

test("a question is sent with structured output, effort and server-side fallbacks", async () => {
  api.mode = "sql";
  const r = await ask();
  assert.equal(r.mode, "model");
  assert.equal(r.model, "claude-opus-5-5");
  assert.equal(r.title, "Stars");
  assert.equal(r.result.rows, 2, "the generated SQL ran through the guard and ClickHouse");

  const sent = api.requests.at(-1);
  assert.match(sent.url, /^\/v1\/messages(\?|$)/);
  assert.match(sent.headers["anthropic-beta"], /server-side-fallback-2026-07-01/);
  assert.equal(sent.body.model, "claude-opus-5-5");
  assert.equal(sent.body.fallbacks, "default");
  assert.equal(sent.body.output_config.effort, "low");
  assert.equal(sent.body.output_config.format.type, "json_schema");
  assert.deepEqual(sent.body.output_config.format.schema.required, ["title", "sql", "explanation", "chart"]);
  assert.match(sent.body.system, /2026-03-01 00:00:00/);
  assert.deepEqual(sent.body.messages, [{ role: "user", content: "Which repositories have the most stars?" }]);
  assert.equal(sent.body.thinking, undefined, "thinking is left to the model default");
});

test("unsafe generated SQL is stopped by the guard and reported, not executed", async () => {
  api.mode = "unsafe";
  const r = await ask();
  assert.equal(r.mode, "model");
  assert.equal(r.result, null);
  assert.match(r.error, /Only SELECT/);
});

test("a rejected query is sent back once with its error, and the correction is shown", async () => {
  api.mode = "corrects";
  const calls = api.requests.length;
  const r = await ask("Stars per repository, please");
  assert.equal(api.requests.length, calls + 2);
  assert.match(lastPrompt(), /^Stars per repository, please\n[\s\S]*SELECT nope FROM github_events[\s\S]*nope/);
  assert.equal(r.error, null);
  assert.equal(r.result.rows, 2);
  assert.match(r.sql, /count\(\) AS stars/);
  assert.equal(r.corrected.sql, "SELECT nope FROM github_events");
  assert.ok(r.corrected.error.length > 0);
});

test("a second rejection is reported, not retried again", async () => {
  api.mode = "rejected";
  const calls = api.requests.length;
  const r = await ask("Something it cannot write");
  assert.equal(api.requests.length, calls + 2);
  assert.equal(r.result, null);
  assert.ok(r.error);
  assert.ok(r.corrected);
});

test("when the correction fails, the first error stands", async () => {
  api.mode = "refusesToCorrect";
  const r = await ask("Something it will not correct");
  assert.equal(r.mode, "model");
  assert.ok(r.error);
  assert.equal(r.corrected, null);
});

test("an unreachable ClickHouse is not the query's fault: no correction is asked for", async () => {
  api.mode = "sql";
  const calls = api.requests.length;
  mock.down = true;
  try {
    await ask("Stars while the server is away " + calls);
  } finally {
    mock.down = false;
  }
  assert.equal(api.requests.length, calls + 1);
});

test("a refusal falls back to the rules with a notice", async () => {
  api.mode = "refusal";
  const r = await ask("Most forked repositories in the last 7 days");
  assert.equal(r.mode, "rules");
  assert.match(r.notice, /^Answered with built-in rules: The model declined/);
  assert.match(r.title, /forked/);
  assert.equal(r.result.rows, 2);
});

test("an empty answer falls back to the rules", async () => {
  api.mode = "empty";
  const r = await ask();
  assert.equal(r.mode, "rules");
  assert.match(r.notice, /empty answer/);
});

test("an API error falls back to the rules and names the status", async () => {
  api.mode = "badRequest";
  const r = await ask();
  assert.equal(r.mode, "rules");
  assert.match(r.notice, /model API error 400/);
});

test("summaries use the model, and fall back the same way", async () => {
  api.mode = "brief";
  const ok = await (await app.post("/api/repo/facebook/react/brief", {})).json();
  assert.equal(ok.mode, "model");
  assert.match(ok.markdown, /^\*\*Momentum\.\*\* Up\./);
  const sent = api.requests.at(-1).body;
  assert.equal(sent.output_config.effort, "low");
  assert.match(sent.messages[0].content, /"stars": 290257/);
  assert.ok(
    !("statistics" in JSON.parse(sent.messages[0].content.split("\n").slice(1).join("\n"))),
    "query statistics are not sent to the model"
  );

  api.mode = "refusal";
  const fallback = await (await app.post("/api/repo/facebook/react/brief", {})).json();
  assert.equal(fallback.mode, "rules");
  assert.match(fallback.notice, /^Written with built-in rules/);
});

// Last: rejected credentials switch the model off until restart.
test("rejected credentials disable the model instead of failing every request", async () => {
  api.mode = "unauthorized";
  const first = await ask();
  assert.equal(first.mode, "rules");
  const calls = api.requests.length;

  const health = await (await app.get("/api/health")).json();
  assert.equal(health.ai.enabled, false);
  assert.match(health.ai.reason, /rejected \(401\)/);

  const second = await ask();
  assert.equal(second.mode, "rules");
  assert.equal(second.notice, null);
  assert.equal(api.requests.length, calls, "no further calls after credentials were rejected");
});
