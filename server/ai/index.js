// Assistant: Claude turns questions into ClickHouse SQL and repository metrics into short summaries.
// When the model is disabled, unconfigured or unreachable, the rule-based templates take over.
import Anthropic from "@anthropic-ai/sdk";
import { config } from "../config.js";
import { isPerson } from "../people.js";
import { templateBrief } from "./brief.js";
import { templateSql } from "./rules.js";

let client = null;
let disabledReason = null;

if (!config.ai.enabled) {
  disabledReason = "The assistant model is turned off (OSPHERE_AI=off).";
} else {
  try {
    client = new Anthropic(); // ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, or an `ant auth login` profile
  } catch (err) {
    disabledReason = `No model credentials (${String(err.message).split("\n")[0]}).`;
  }
  // Free check at startup so /api/health reports the real state before the first request.
  client?.models
    .list({ limit: 1 })
    .then(() => console.log("[assistant] model credentials OK"))
    .catch((err) => noteFailure(err));
}

export function aiStatus() {
  return { enabled: Boolean(client) && !disabledReason, model: config.ai.model, reason: disabledReason };
}

export const SQL_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "sql", "explanation", "chart"],
  properties: {
    title: { type: "string", description: "Short title for the result, under 60 characters." },
    sql: {
      type: "string",
      description: "One ClickHouse SELECT statement, with no trailing semicolon and no FORMAT clause.",
    },
    explanation: {
      type: "string",
      description: "One or two sentences saying what the query measures and any caveats.",
    },
    chart: {
      type: "object",
      additionalProperties: false,
      required: ["type", "x", "y"],
      properties: {
        type: { type: "string", enum: ["line", "bar", "table", "number"] },
        x: { type: "string", description: "Column for the x axis or category; empty for table/number." },
        y: { type: "string", description: "Numeric column to plot; empty for table." },
      },
    },
  },
};

export function sqlSystemPrompt(end) {
  return `You are OSphere's analytics engineer. You turn questions about open-source activity into one ClickHouse SQL query.

Table: github_events (one row per public GitHub event, from GH Archive; 11+ billion rows).
Columns:
- event_type Enum8: 'WatchEvent' (= a star), 'ForkEvent', 'PushEvent', 'PullRequestEvent', 'IssuesEvent', 'IssueCommentEvent',
  'PullRequestReviewEvent', 'PullRequestReviewCommentEvent', 'ReleaseEvent', 'CreateEvent', 'DeleteEvent', 'MemberEvent', 'PublicEvent', 'CommitCommentEvent', 'GollumEvent'
- actor_login LowCardinality(String): who did it
- repo_name LowCardinality(String): 'owner/name', case-sensitive (e.g. 'facebook/react', 'ClickHouse/ClickHouse')
- created_at DateTime (UTC)
- action Enum8: 'opened','closed','reopened','created','started','published', ... ('none' when not applicable)
- merged UInt8, merged_at DateTime, merged_by, closed_at. How a merge is recorded changed over time, so detect a merged PR with:
  (action = 'merged' OR (action = 'closed' AND (merged = 1 OR merged_at > toDateTime(86400))))
  The source has no merge data from 2025-10-09 to 2025-12-01; say so if a question covers that period.
- From 2025-10-09, pull request titles, labels, commits, additions, deletions and push_size are empty in the source.
- number UInt32, title String, labels Array(LowCardinality(String)), state Enum8('none','open','closed')
- comments, review_comments, commits, additions, deletions, changed_files UInt32
- author_association Enum8('NONE','CONTRIBUTOR','OWNER','COLLABORATOR','MEMBER','MANNEQUIN')
- push_size, push_distinct_size UInt32; release_tag_name String; review_state Enum8('none','approved','changes_requested','commented','dismissed','pending')
- ref LowCardinality(String), ref_type Enum8('none','branch','tag','repository','unknown')

Rules:
- The dataset's reliable "now" is ${end} UTC. Express "recent", "this month", "last N days" relative to it:
  created_at >= toDateTime('${end}') - INTERVAL N DAY AND created_at < toDateTime('${end}'). Never use now() or today().
- Stars = count of WatchEvent. Opened PRs = PullRequestEvent with action = 'opened'.
  Merged PRs = PullRequestEvent with (action = 'merged' OR (action = 'closed' AND (merged = 1 OR merged_at > toDateTime(86400)))).
- Exclude bots when ranking or counting people: ${isPerson()}.
- Always filter on event_type when you can (it is the first column of the sort key), and bound time ranges for heavy scans.
- Return at most 100 rows (add LIMIT). Give columns readable snake_case aliases.
- For time series, put the time bucket first (toStartOfMonth / toStartOfWeek / toDate) and ORDER BY it ascending.
- There is no language, topic, location or company column. If the question needs one, answer the closest question the data supports and say so in the explanation.
- Choose chart.type: 'line' for time series, 'bar' for rankings (25 rows or fewer), 'number' for a single value, otherwise 'table'.`;
}

const BRIEF_SYSTEM =
  "You are an open-source analyst. Write a short summary (110-150 words) in Markdown with exactly four paragraphs that start with the bold labels **Momentum.**, **Community.**, **Delivery.** and **Watch.**. Use only the numbers provided and never invent facts. The data covers public GitHub activity only. Plain, factual tone.";

async function callModel(params) {
  const response = await client.beta.messages.create({
    model: config.ai.model,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    ...params,
  });
  if (response.stop_reason === "refusal") throw new Error("The model declined this request.");
  const text = response.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
  if (!text) throw new Error("The model returned an empty answer.");
  return { text, model: response.model };
}

async function writeSql(end, content) {
  const { text, model } = await callModel({
    output_config: { effort: config.ai.effort, format: { type: "json_schema", schema: SQL_SCHEMA } },
    system: sqlSystemPrompt(end),
    messages: [{ role: "user", content }],
  });
  return { ...JSON.parse(text), mode: "model", model };
}

/** Converts a natural-language question into { title, sql, explanation, chart, mode }. */
export async function questionToSql(question, end) {
  if (client && !disabledReason) {
    try {
      return await writeSql(end, question);
    } catch (err) {
      noteFailure(err);
      const plan = templateSql(question, end);
      const notice = [`Answered with built-in rules: ${describe(err)}`, plan.notice].filter(Boolean).join(" ");
      return { ...plan, mode: "rules", notice };
    }
  }
  return { ...templateSql(question, end), mode: "rules" };
}

/** Asks once for a corrected query after `error`. Returns null when the model gives none. */
export async function correctSql(question, end, plan, error) {
  if (!client || disabledReason) return null;
  try {
    return await writeSql(
      end,
      `${question}

This query was written to answer the question above, and it was rejected. Correct it so that it still answers the question.

Query:
${plan.sql}

Error:
${error}`
    );
  } catch (err) {
    noteFailure(err);
    return null;
  }
}

/** Writes a short Markdown summary for a repository from its metrics. */
export async function repoBrief(metrics) {
  if (client && !disabledReason) {
    try {
      const { text, model } = await callModel({
        output_config: { effort: "low" },
        system: BRIEF_SYSTEM,
        messages: [{ role: "user", content: "Repository metrics (JSON):\n" + JSON.stringify(metrics, null, 2) }],
      });
      return { markdown: text, mode: "model", model };
    } catch (err) {
      noteFailure(err);
      return {
        markdown: templateBrief(metrics),
        mode: "rules",
        notice: `Written with built-in rules: ${describe(err)}`,
      };
    }
  }
  return { markdown: templateBrief(metrics), mode: "rules", notice: null };
}

function noteFailure(err) {
  // Missing or rejected credentials won't fix themselves: stop calling the model until restart.
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    disabledReason = `Model credentials were rejected (${err.status}).`;
  } else if (
    err instanceof Anthropic.AnthropicError &&
    !(err instanceof Anthropic.APIError) &&
    /authentication|api.?key|auth token/i.test(err.message)
  ) {
    disabledReason = "No model credentials: set ANTHROPIC_API_KEY or run `ant auth login`.";
  }
  console.warn("[assistant]", describe(err));
}

function describe(err) {
  if (err instanceof Anthropic.RateLimitError) return "the model rate limit was reached, try again shortly.";
  if (err instanceof Anthropic.APIConnectionError) return "the model API could not be reached.";
  if (err instanceof Anthropic.APIError) return `model API error ${err.status ?? ""}: ${err.message}`.trim();
  return err?.message || String(err);
}
