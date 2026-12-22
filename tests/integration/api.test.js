// End-to-end API behaviour over real HTTP, with ClickHouse replaced by the mock.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "../helpers/app.js";
import { KNOWN_REPO, KNOWN_DEV, mock } from "../helpers/mock-clickhouse.js";
import pkg from "../../package.json" with { type: "json" };

let app;
before(async () => (app = await startApp()));
after(() => app.close());

const json = async (res) => ({ status: res.status, headers: res.headers, body: await res.json() });
const lastSql = () => mock.requests.at(-1);

describe("service endpoints", () => {
  test("GET /api/coverage returns weekly totals up to the newest event and the source notes", async () => {
    const { status, body } = await json(await app.get("/api/coverage"));
    assert.equal(status, 200);
    assert.equal(body.end, "2026-03-01 00:00:00");
    assert.equal(body.newest, "2026-12-16 14:59:58");
    assert.equal(body.weeks.length, 4);
    assert.deepEqual(Object.keys(body.weeks[0]), ["week", "events", "stars", "prs_opened", "prs_merged", "pushes"]);
    assert.ok(body.notes.some((n) => n.title === "No merge data" && n.to === "2025-12-02"));
    const sql = mock.requests.findLast((r) => r.sql.includes("AS week"));
    assert.match(sql.sql, /INTERVAL \{weeks:UInt16\} WEEK/);
    assert.equal(sql.params.weeks, "104");
  });

  test("GET /api/live answers without touching ClickHouse", async () => {
    const n = mock.requests.length;
    const { status, body } = await json(await app.get("/api/live"));
    assert.equal(status, 200);
    assert.deepEqual(body, { ok: true, version: pkg.version });
    assert.equal(mock.requests.length, n);
  });

  test("GET /api/health reports ClickHouse, the assistant and the data window", async () => {
    const { status, body } = await json(await app.get("/api/health"));
    assert.equal(status, 200);
    assert.equal(body.version, pkg.version);
    assert.equal(body.clickhouse.ok, true);
    assert.equal(typeof body.clickhouse.latencyMs, "number");
    assert.equal(body.ai.enabled, false);
    assert.equal(body.dataEnd, "2026-03-01 00:00:00");
  });
});

describe("explore", () => {
  test("pulse returns totals and an hourly series", async () => {
    const { status, body } = await json(await app.get("/api/pulse"));
    assert.equal(status, 200);
    assert.equal(body.totals.stars, 109271);
    assert.ok(body.series.length > 0);
    assert.equal(lastSql().params.end, "2026-03-01 00:00:00");
  });

  test("trending fills a sparkline for every day in the window", async () => {
    const { body } = await json(await app.get("/api/trending?days=7"));
    assert.equal(body.days, 7);
    assert.equal(body.repos[0].repo, "openclaw/openclaw");
    assert.equal(body.repos[0].spark.length, 7);
    assert.equal(body.repos[0].forks, 240 * 7);
    assert.deepEqual(body.repos[1].spark, Array(7).fill(0), "a repo without detail rows gets zeros");
  });

  test("trending and creators accept only 1, 7 or 30 days", async () => {
    for (const path of ["/api/trending?days=2", "/api/trending?days=abc", "/api/creators?days=365"]) {
      const { status, body } = await json(await app.get(path));
      assert.equal(status, 400, path);
      assert.match(body.error, /days must be one of 1, 7, 30/);
    }
  });

  test("creators lists owners by stars", async () => {
    const { body } = await json(await app.get("/api/creators?days=30"));
    assert.equal(body.creators[0].owner, "openclaw");
    assert.equal(body.creators[0].top_repo, "openclaw/openclaw");
  });

  test("search needs two characters and escapes LIKE wildcards", async () => {
    assert.deepEqual((await json(await app.get("/api/search?q=a"))).body, { repos: [], developers: [] });
    const { body } = await json(await app.get("/api/search?q=re_act%25"));
    assert.equal(body.repos[0].name, KNOWN_REPO);
    const sent = mock.requests.filter((r) => r.sql.includes("ILIKE")).at(-1);
    assert.equal(sent.params.like, "%re\\\\_act\\\\%%", "the value is escaped for LIKE, then for transport");
    assert.equal((await app.get("/api/search?q=" + "x".repeat(81))).status, 400);
  });
});

describe("repository", () => {
  const base = `/api/repo/${KNOWN_REPO}`;

  test("overview returns metrics for a known repository", async () => {
    const { status, body } = await json(await app.get(base + "/overview"));
    assert.equal(status, 200);
    assert.equal(body.found, true);
    assert.equal(body.stars, 290257);
    assert.equal(body.first_seen, "2013-05-29 17:00:00");
  });

  test("overview redirects to the canonical casing", async () => {
    const { body } = await json(await app.get("/api/repo/FACEBOOK/React/overview"));
    assert.equal(body.found, false);
    assert.equal(body.redirect, KNOWN_REPO);
  });

  test("overview reports an unknown repository as not found", async () => {
    const { status, body } = await json(await app.get("/api/repo/nobody/nothing/overview"));
    assert.equal(status, 200);
    assert.equal(body.found, false);
    assert.equal(body.redirect, undefined);
  });

  test("releases are listed by day with the work since the one before", async () => {
    const { body } = await json(await app.get(base + "/releases"));
    assert.equal(body.points.length, 24);
    assert.deepEqual(body.points.at(-3), { month: "2025-12-01", stable_days: 2, prerelease_days: 0 });
    assert.deepEqual(body.points.at(-2), { month: "2026-01-01", stable_days: 0, prerelease_days: 1 });
    assert.equal(body.only_prereleases, false);
    assert.equal(body.median_days_between, 61);
    assert.deepEqual(
      body.releases.map((r) => [r.day, r.tag_count, r.days_since_previous, r.merged_since_previous]),
      [
        ["2026-02-10", 1, 61, 40],
        ["2025-12-11", 5, 8, 6],
        ["2025-12-03", 1, 128, null], // covers the weeks without merge data
        ["2025-07-28", 1, null, null],
      ]
    );
  });

  test("peers ranks every metric and counts silent peers as zero", async () => {
    const { body } = await json(await app.get(base + "/peers"));
    assert.equal(body.peers.count, 4);
    assert.deepEqual(body.metrics[0], { id: "stars", value: 5000, median: 2500, percentile: 75 });
    assert.equal(body.metrics.find((m) => m.id === "contributors").percentile, 100);
    assert.equal(body.metrics.find((m) => m.id === "prs").percentile, 13); // tied with the silent peer
    const small = await json(await app.get("/api/repo/nobody/nothing/peers"));
    assert.equal(small.body.peers, null);
  });

  test("health averages the parts that have data and shows its inputs and query", async () => {
    const { body } = await json(await app.get(base + "/health"));
    assert.deepEqual(
      body.parts.map((p) => [p.id, p.score]),
      [
        ["review", 57],
        ["merge_rate", 8],
        ["growth", 49],
        ["bus_factor", 43],
        ["releases", null],
      ]
    );
    assert.equal(body.score, 39);
    assert.equal(body.inputs.merged_rated, 465);
    assert.match(body.sql, /repo_name IN \['facebook\/react'\]/);
    assert.doesNotMatch(body.sql, /[{}]/);
  });

  test("star accounts marks only months with enough accounts and a share far above GitHub's", async () => {
    const { body } = await json(await app.get(base + "/star-accounts"));
    assert.equal(body.points.length, 12);
    assert.deepEqual(body.points.at(-2), {
      month: "2026-01-01",
      stars: 350,
      sampled: 100,
      share: 0.6,
      github_share: 0.05,
      unusual: true,
    });
    const december = body.points.at(-3); // 19 of 20 accounts, but too few to judge
    assert.deepEqual([december.share, december.unusual], [null, false]);
    assert.equal(body.points.at(-1).unusual, false);
    assert.equal(body.share, 0.415);
    assert.equal(body.github_share, 0.05);
  });

  test("bus factor gives shares, and no figure for months with too few merges", async () => {
    const { body } = await json(await app.get(base + "/bus-factor"));
    assert.equal(body.points.length, 24);
    assert.deepEqual(body.points.at(-1), {
      month: "2026-02-01",
      merged: 400,
      people: 48,
      bus_factor: 2,
      top1: 0.335,
      top3: 0.62,
      top5: 0.755,
    });
    const december = body.points.at(-3);
    assert.equal(december.merged, 12);
    assert.equal(december.bus_factor, null);
    assert.equal(december.top1, null);
    assert.deepEqual(body.leaders[0], { login: "gaearon", merged: 134 });
  });

  test("lifecycle keeps every month, and hides medians of small samples", async () => {
    const { body } = await json(await app.get(base + "/lifecycle"));
    assert.equal(body.points.length, 24);
    assert.equal(body.points.at(-1).month, "2026-02-01");
    assert.equal(body.points.at(-1).merge_p50_hours, 7);
    const october = body.points.find((p) => p.month === "2025-10-01");
    assert.equal(october.merge_sample, 3);
    assert.equal(october.merge_p50_hours, null);
    assert.equal(body.year.merged, 860);
  });

  test("stars, flow, heatmap and contributors", async () => {
    assert.equal((await json(await app.get(base + "/stars"))).body.points.length, 5);
    assert.equal((await json(await app.get(base + "/flow"))).body.points[0].prs_merged, 130);
    assert.deepEqual((await json(await app.get(base + "/heatmap"))).body.cells[0], [15, 0, 420], "Monday is row 0");
    assert.equal((await json(await app.get(base + "/contributors"))).body.contributors[0].login, KNOWN_DEV);
  });

  test("merged pull requests are counted in both of the source's formats", async () => {
    await app.get(base + "/flow");
    await app.get(base);
    for (const sql of mock.requests.filter((r) => r.sql.includes("prs_merged")).map((r) => r.sql)) {
      assert.match(
        sql,
        /action = 'merged' OR \(action = 'closed' AND \(merged = 1 OR merged_at > toDateTime\(86400\)\)\)/
      );
    }
    assert.ok(mock.requests.some((r) => r.sql.includes("prs_merged")));
  });

  test("the summary is generated from the repository's metrics", async () => {
    const { status, body } = await json(await app.post(base + "/brief", {}));
    assert.equal(status, 200);
    assert.equal(body.mode, "rules");
    assert.match(body.markdown, /290,257 stars/);
  });

  test("a summary of an unknown repository is a 404", async () => {
    const { status, body } = await json(await app.post("/api/repo/nobody/nothing/brief", {}));
    assert.equal(status, 404);
    assert.match(body.error, /nobody\/nothing/);
  });

  test("invalid names are rejected before any query runs", async () => {
    const n = mock.requests.length;
    for (const path of [
      "/api/repo/a%20b/c/overview",
      "/api/repo/a/b%27%3B--/stars",
      "/api/repo/" + "x".repeat(101) + "/y/flow",
    ]) {
      assert.equal((await app.get(path)).status, 400, path);
    }
    assert.equal(mock.requests.length, n);
  });
});

describe("compare and developer", () => {
  test("compare returns cumulative series and totals in request order", async () => {
    const { body } = await json(await app.get("/api/compare?repos=facebook/react,vuejs/core"));
    assert.deepEqual(
      body.series.map((s) => s.repo),
      ["facebook/react", "vuejs/core"]
    );
    assert.deepEqual(body.series[0].cumulative, [100, 200, 300, 400, 500]);
    assert.equal(body.totals[1].stars, 2000);
    assert.equal(lastSql().params.repos, "['facebook/react','vuejs/core']");
  });

  test("compare needs two to four valid, distinct repositories", async () => {
    for (const q of ["", "a/b", "a/b,a/b", "a/b,c/d,e/f,g/h,i/j", "a/b,not-a-repo"]) {
      assert.equal((await app.get("/api/compare?repos=" + q)).status, 400, q);
    }
  });

  test("developer profile, and an unknown developer", async () => {
    const known = (await json(await app.get(`/api/developer/${KNOWN_DEV}`))).body;
    assert.equal(known.found, true);
    assert.equal(known.total, 7400);
    assert.equal(known.first_seen, "2011-02-01 10:00:00");
    assert.equal(known.last_seen, "2026-02-28 10:00:00");
    assert.equal((await json(await app.get("/api/developer/ghost"))).body.found, false);
    assert.equal((await app.get("/api/developer/bad%20name")).status, 400);
    assert.equal((await app.get("/api/developer/a%2")).status, 400, "broken percent-encoding");
  });
});

describe("SQL and Ask", () => {
  test("SQL runs a guarded query and returns statistics", async () => {
    const { status, body } = await json(await app.post("/api/sql", { sql: "SELECT repo_name FROM github_events" }));
    assert.equal(status, 200);
    assert.equal(body.rows, 2);
    assert.equal(typeof body.wallMs, "number");
    assert.equal(body.statistics.rows_read, 1_250_000);
    assert.match(lastSql().sql, /^SELECT \* FROM \(\nSELECT repo_name FROM github_events\n\) LIMIT 1000$/);
  });

  test("SQL rejects unsafe queries without reaching ClickHouse", async () => {
    const n = mock.requests.length;
    const { status, body } = await json(await app.post("/api/sql", { sql: "DROP TABLE github_events" }));
    assert.equal(status, 400);
    assert.match(body.error, /Only SELECT/);
    assert.equal(mock.requests.length, n);
  });

  test("ClickHouse errors come back as readable 400s", async () => {
    const { status, body } = await json(await app.post("/api/sql", { sql: "SELECT nope" }));
    assert.equal(status, 400);
    assert.match(body.error, /^Missing columns/);
  });

  test("malformed bodies are rejected", async () => {
    assert.equal((await app.post("/api/sql", "{not json")).status, 400);
    assert.equal((await app.post("/api/sql", "[1,2]")).status, 400);
    assert.equal((await app.post("/api/sql", { sql: "SELECT '" + "x".repeat(100_001) + "'" })).status, 413);
  });

  test("Ask answers with rules, returns SQL, result and chart hint", async () => {
    const { status, body } = await json(await app.post("/api/ask", { question: "Top contributors to facebook/react" }));
    assert.equal(status, 200);
    assert.equal(body.mode, "rules");
    assert.match(body.sql, /facebook\/react/);
    assert.equal(body.result.rows, 2);
    assert.equal(body.error, null);
    assert.equal(body.chart.type, "bar");
  });

  test("Ask validates question length", async () => {
    assert.equal((await app.post("/api/ask", { question: "hi" })).status, 400);
    assert.equal((await app.post("/api/ask", { question: 42 })).status, 400);
    assert.equal((await app.post("/api/ask", { question: "x".repeat(1001) })).status, 400);
  });
});

describe("HTTP behaviour", () => {
  test("wrong method is a 405 with an Allow header", async () => {
    const res = await app.post("/api/pulse", {});
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("allow"), "GET");
    const page = await app.get("/", { method: "DELETE" });
    assert.equal(page.status, 405);
    assert.equal(page.headers.get("allow"), "GET, HEAD");
  });

  test("unknown API paths are a JSON 404", async () => {
    const { status, body } = await json(await app.get("/api/nope"));
    assert.equal(status, 404);
    assert.match(body.error, /no API endpoint/);
  });

  test("API responses are never cached", async () => {
    assert.equal((await app.get("/api/live")).headers.get("cache-control"), "no-store");
  });
});
