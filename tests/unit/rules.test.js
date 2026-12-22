import { test } from "node:test";
import assert from "node:assert/strict";
import { windowDays, extractRepo, extractRepos, templateSql } from "../../server/ai/rules.js";
import { templateBrief, growthPct } from "../../server/ai/brief.js";
import { guardSql } from "../../server/sqlGuard.js";

const END = "2026-03-01 00:00:00";

test("windowDays reads common phrasings and defaults to 30", () => {
  assert.equal(windowDays("stars in the last 7 days"), 7);
  assert.equal(windowDays("past 2 weeks"), 14);
  assert.equal(windowDays("previous month"), 30);
  assert.equal(windowDays("last 3 months"), 90);
  assert.equal(windowDays("last year"), 365);
  assert.equal(windowDays("what happened today"), 1);
  assert.equal(windowDays("in the last 24 hours"), 1);
  assert.equal(windowDays("top repositories"), 30);
});

test("windowDays is capped at ten years and never zero", () => {
  assert.equal(windowDays("last 500 years"), 3650);
  assert.equal(windowDays("last 0 days"), 1);
});

test("extractRepo finds owner/name tokens only", () => {
  assert.equal(extractRepo("Top contributors to facebook/react please"), "facebook/react");
  assert.equal(extractRepo("compare ClickHouse/ClickHouse and duckdb/duckdb"), "ClickHouse/ClickHouse");
  assert.equal(extractRepo("stars and/or forks"), "and/or");
  assert.equal(extractRepo("no repository here"), null);
});

test("extractRepo cannot carry SQL metacharacters into a query", () => {
  for (const q of ["contributors to a/b' OR 1=1 --", "a/b'); DROP TABLE t; --", "x/y\\' OR '1'='1"]) {
    const repo = extractRepo(q);
    assert.ok(repo === null || /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo), `unsafe token: ${repo}`);
  }
});

const QUESTIONS = {
  "Top contributors to facebook/react": { title: /contributors to facebook\/react/, chart: "bar" },
  "How has vercel/next.js grown?": { title: /Star history of vercel\/next\.js/, chart: "line" },
  "Most forked repositories in the last 7 days": { title: /forked/, chart: "bar" },
  "Which repos had the most pull requests this month?": { title: /pull requests/, chart: "bar" },
  "Which repositories had the most new issues last month?": { title: /issues/, chart: "bar" },
  "Who are the most active developers?": { title: /developers/, chart: "bar" },
  "What happened on GitHub in the last 24 hours?": { title: /event type in the last 24 hours/, chart: "bar" },
  "Daily stars across GitHub over the last 90 days": { title: /Daily stars.*90 days/, chart: "line" },
  "Which repositories gained the most stars in the last 30 days?": { title: /Most starred/, chart: "bar" },
};

for (const [question, expected] of Object.entries(QUESTIONS)) {
  test(`templateSql: "${question}"`, () => {
    const r = templateSql(question, END);
    assert.match(r.title, expected.title);
    assert.equal(r.chart.type, expected.chart);
    assert.ok(r.explanation.length > 10);
    assert.match(r.sql, new RegExp(`\\b${r.chart.x}\\b`), "chart x column is selected");
    assert.match(r.sql, new RegExp(`\\b${r.chart.y}\\b`), "chart y column is selected");
    assert.doesNotThrow(() => guardSql(r.sql), "every template passes the SQL guard");
  });
}

test("templateSql bounds every scan by the data window", () => {
  for (const q of Object.keys(QUESTIONS))
    assert.match(templateSql(q, END).sql, /created_at < toDateTime\('2026-03-01 00:00:00'\)/);
});

test("the rules read number words, months, years, owners and people", () => {
  assert.equal(windowDays("past two weeks"), 14);
  assert.deepEqual(extractRepos("facebook/react vs vuejs/core, or facebook/react?"), ["facebook/react", "vuejs/core"]);
  const sql = (q) => templateSql(q, END).sql;
  assert.match(sql("Most starred repositories in December 2025"), />= '2025-12-01' AND created_at < '2026-01-01'/);
  assert.match(sql("How many stars did vercel/next.js get in 2024?"), />= '2024-01-01' AND created_at < '2025-01-01'/);
  assert.match(sql("Top 5 repos of the microsoft organization by stars"), /LIKE 'microsoft\/%'[\s\S]*LIMIT 5$/);
  assert.match(sql("How many pull requests did @gaearon open?"), /actor_login = 'gaearon'/);
  assert.match(
    sql("Who reviewed the most pull requests last week?"),
    /PullRequestReviewEvent[\s\S]*NOT LIKE '%\[bot\]'/
  );
});

test("the rules say so when they cannot answer", () => {
  const notice = (q) => templateSql(q, END).notice;
  assert.equal(notice("Most forked repositories in the last 7 days"), null);
  assert.match(notice("How many downloads does facebook/react have?"), /do not record downloads/);
  assert.match(notice("What percentage of pull requests came from bots?"), /cannot work out shares/);
  assert.match(notice("Will it rain tomorrow?"), /did not recognize/);
});

test("names in a question cannot carry SQL into the query", () => {
  for (const q of ["stars by user x' OR 1=1", "repos of the a'b organization", "stars of @x'; DROP TABLE t"])
    assert.doesNotMatch(templateSql(q, END).sql, /OR 1=1|DROP|a'b/);
});

test("growthPct handles a missing baseline", () => {
  assert.equal(growthPct(150, 100), 50);
  assert.equal(growthPct(50, 100), -50);
  assert.equal(growthPct(10, 0), null);
});

const METRICS = {
  stars: 290257,
  stars_30d: 364,
  stars_prev_30d: 353,
  forks: 75502,
  contributors: 26540,
  contributors_30d: 116,
  prs_opened: 17473,
  prs_merged: 11532,
  issues_opened: 14796,
  issues_closed: 13760,
  releases: 120,
};

test("templateBrief writes the four sections in order", () => {
  const md = templateBrief(METRICS);
  const order = ["**Momentum.**", "**Community.**", "**Delivery.**", "**Watch.**"].map((h) => md.indexOf(h));
  assert.ok(order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1])));
  assert.match(md, /290,257 stars/);
  assert.match(md, /\+3% against the previous 30 days/);
  assert.match(md, /66%/);
  assert.match(md, /Nothing in these numbers needs attention/);
});

test("templateBrief flags falling momentum and slow triage", () => {
  const md = templateBrief({
    ...METRICS,
    stars_30d: 50,
    stars_prev_30d: 100,
    issues_closed: 100,
    prs_merged: 100,
    contributors_30d: 2,
  });
  assert.match(md, /star growth fell 50%/i);
  assert.match(md, /issues have been closed/);
  assert.match(md, /low pull request merge rate/);
  assert.match(md, /fewer than five people/);
});

test("templateBrief tolerates empty metrics", () => {
  assert.doesNotThrow(() => templateBrief({}));
});
