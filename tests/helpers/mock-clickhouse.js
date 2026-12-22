// A stand-in for the ClickHouse HTTP interface. It recognises each catalog query by a distinctive SQL
// fragment and returns small, realistic fixtures in ClickHouse's FORMAT JSON shape. Every request is
// recorded, so tests can assert on the SQL text, the typed parameters and the settings that were sent.
import http from "node:http";

export const KNOWN_REPO = "facebook/react";
export const KNOWN_DEV = "gaearon";
export const UNKNOWN_COLUMN_ERROR =
  "Code: 47. DB::Exception: Missing columns: 'nope' while processing query: 'SELECT nope', required columns: 'nope'. (UNKNOWN_IDENTIFIER) (version 25.3.1.1 (official build))";

const HOURS = Array.from({ length: 24 }, (_, h) => `2026-02-28 ${String(h).padStart(2, "0")}:00:00`);
const MONTHS = ["2025-10-01", "2025-11-01", "2025-12-01", "2026-01-01", "2026-02-01"];
const DAYS = ["2026-02-22", "2026-02-23", "2026-02-24", "2026-02-25", "2026-02-26", "2026-02-27", "2026-02-28"];

function fixtures(sql, p) {
  const has = (s) => sql.includes(s);
  if (has("getSetting('readonly')")) return [{ ro: mock.readonly }];
  if (/^\s*SELECT 1\s*$/.test(sql)) return [{ 1: 1 }];

  // Coverage
  if (has("toStartOfWeek(created_at, 1)) AS week"))
    return ["2026-02-16", "2026-02-23", "2026-03-02", "2026-03-09"].map((week, i) => ({
      week,
      events: 24_000_000 - i * 1_000_000,
      stars: i < 2 ? 640_000 : 80_000,
      prs_opened: i < 2 ? 700_000 : 90_000,
      prs_merged: i < 2 ? 490_000 : 60_000,
      pushes: 16_000_000,
      newest: "2026-12-16 14:59:58",
    }));

  // Explore
  if (has("toStartOfHour(created_at) AS t"))
    return HOURS.flatMap((t, i) => [
      { t, type: "WatchEvent", c: 4000 + i * 10 },
      { t, type: "PullRequestEvent", c: 5000 + i * 5 },
      { t, type: "PushEvent", c: 90000 },
    ]);
  if (has("uniq(actor_login) AS developers"))
    return [{ events: 3719729, developers: 612640, repos: 860467, stars: 109271, prs: 121940, pushes: 2475586 }];
  if (has("splitByChar('/', repo)[1] AS owner"))
    return [
      { owner: "openclaw", stars: 7300, repos: 2, top_repo: "openclaw/openclaw" },
      { owner: "D4Vinci", stars: 2484, repos: 1, top_repo: "D4Vinci/Scrapling" },
    ];
  if (has("uniq(actor_login) AS stars") && has("LIMIT 25"))
    return [
      { repo_name: "openclaw/openclaw", stars: 7161 },
      { repo_name: KNOWN_REPO, stars: 512 },
    ];
  if (has("AS tag_count"))
    return p.repo === KNOWN_REPO
      ? [
          { day: "2025-07-28", prerelease: 0, tag_count: 1, tags: ["v19.1.1"] },
          { day: "2025-12-03", prerelease: 0, tag_count: 1, tags: ["v19.1.2"] },
          { day: "2025-12-11", prerelease: 0, tag_count: 5, tags: ["v19.0.3", "v19.1.4", "v19.2.2"] },
          { day: "2026-01-20", prerelease: 1, tag_count: 1, tags: ["v19.3.0-rc.1"] },
          { day: "2026-02-10", prerelease: 0, tag_count: 1, tags: ["v19.3.0"] },
        ]
      : [];
  if (has("AS merged_that_day"))
    return [
      { day: "2025-12-03", merged_that_day: 7 },
      { day: "2025-12-05", merged_that_day: 4 },
      { day: "2025-12-11", merged_that_day: 2 },
      { day: "2026-01-15", merged_that_day: 40 },
    ];
  if (has("AS own_stars"))
    return [
      p.repo === KNOWN_REPO
        ? { own_stars: 290257, own_first: "2013-05-29 20:59:51" }
        : { own_stars: 0, own_first: "1970-01-01 00:00:00" },
    ];
  if (has("AS peer_count"))
    return [{ peer_count: 4, stars_min: 80000, stars_max: 400000, year_min: 2012, year_max: 2016 }];
  if (has("'peers' AS source"))
    return [
      { repo: KNOWN_REPO, stars: 5000, forks: 100, prs: 0, issues: 50, contributors: 700 },
      { repo: "a/a", stars: 4000, forks: 100, prs: 10, issues: 60, contributors: 600 },
      { repo: "b/b", stars: 6000, forks: 100, prs: 20, issues: 70, contributors: 500 },
      { repo: "c/c", stars: 1000, forks: 100, prs: 30, issues: 80, contributors: 400 },
    ]; // the fourth peer had no activity
  if (has("toString(toDate(created_at)) AS d") || has("toString(r.day) AS d"))
    return p.repos.includes("openclaw/openclaw")
      ? DAYS.map((d, i) => ({
          repo_name: "openclaw/openclaw",
          d,
          stars: 900 + i * 20,
          forks: 240,
          prs: 150,
        }))
      : [];
  if (has("repo_name ILIKE")) return [{ name: KNOWN_REPO, stars: 290257 }];
  if (has("actor_login ILIKE")) return [{ name: KNOWN_DEV, prs: 1200 }];

  // Repository
  if (has("lower(repo_name) = lower(")) return p.name.toLowerCase() === KNOWN_REPO ? [{ repo_name: KNOWN_REPO }] : [];
  if (has("AS stars_prev_30d")) {
    const known = p.repo === KNOWN_REPO;
    const v = (x) => (known ? x : 0);
    return [
      {
        stars: v(290257),
        forks: v(75502),
        prs_opened: v(17473),
        prs_merged: v(11532),
        issues_opened: v(14796),
        issues_closed: v(13760),
        releases: v(120),
        contributors: v(26540),
        stars_30d: v(364),
        stars_prev_30d: v(353),
        contributors_30d: v(116),
        first_seen: known ? "2013-05-29 17:00:00" : "1970-01-01 00:00:00",
        last_seen: known ? "2026-02-28 23:59:00" : "1970-01-01 00:00:00",
      },
    ];
  }
  if (has("sum(s) OVER")) return MONTHS.map((month, i) => ({ month, stars: 300 + i, total: 289000 + i * 300 }));
  if (has("AS issues_closed") && has("GROUP BY month"))
    return MONTHS.map((month) => ({ month, prs_opened: 200, prs_merged: 130, issues_opened: 150, issues_closed: 140 }));
  if (has("toDayOfWeek(created_at) AS dow"))
    return [
      { dow: 1, hour: 15, c: 420 },
      { dow: 3, hour: 9, c: 120 },
    ];
  if (has("ORDER BY prs * 3")) return [{ login: KNOWN_DEV, prs: 40, pushes: 12, reviews: 300, comments: 220 }];

  if (has("AS github_single_use"))
    return ["2025-12-01", "2026-01-01", "2026-02-01"].map((month) => ({ month, stars: 10000, github_single_use: 500 }));
  if (has("AS single_use"))
    return p.repo === KNOWN_REPO
      ? [
          { month: "2025-12-01", sampled: 20, single_use: 19 },
          { month: "2026-01-01", sampled: 100, single_use: 60 },
          { month: "2026-02-01", sampled: 80, single_use: 4 },
        ]
      : [];
  if (has("AS stars_given")) return p.repo === KNOWN_REPO ? [{ month: "2026-01-01", stars_given: 350 }] : [];
  if (has("AS release_days_before"))
    return String(p.repos).includes(KNOWN_REPO)
      ? [
          {
            repo: KNOWN_REPO,
            reviewed: 526,
            review_hours: 5.73,
            merged_rated: 465,
            closed_rated: 180,
            people: 190,
            people_before: 240,
            merged: 517,
            bus_factor: 2,
            release_days: 0,
            release_days_before: 0,
          },
        ]
      : [];
  if (has("AS bus_factor"))
    return p.repo === KNOWN_REPO
      ? [
          { window_end: "2025-12-01", merged: 12, people: 3, bus_factor: 1, top1: 8, top3: 12, top5: 12 },
          { window_end: "2026-01-01", merged: 500, people: 50, bus_factor: 3, top1: 150, top3: 260, top5: 350 },
          { window_end: "2026-02-01", merged: 400, people: 48, bus_factor: 2, top1: 134, top3: 248, top5: 302 },
        ].map((row) => ({ ...row, leaders: [KNOWN_DEV, "ana-dev"], leader_merges: [134, 80] }))
      : [];
  if (has("GROUP BY kind, bucket")) {
    if (p.repo !== KNOWN_REPO) return [];
    const row = (kind, bucket, total, sample, p50, p90) => ({ kind, bucket, total, sample, p50, p90 });
    return [
      ...MONTHS.slice(2).flatMap((m, i) => [
        row("merge", m, 40, 20 + i, 5 + i, 200),
        row("review", m, 15, 15, 1.5, 30),
      ]),
      row("merge", "2025-10-01", 4, 3, 1, 2),
      row("merge", "year", 860, 214, 14.3, 160),
      row("review", "year", 120, 120, 3.4, 48),
    ];
  }

  // Compare
  if (has("GROUP BY repo_name, month"))
    return p.repos.flatMap((repo, i) => MONTHS.map((month) => ({ repo_name: repo, month, stars: 100 * (i + 1) })));
  if (/GROUP BY repo_name\s*$/.test(sql))
    return p.repos.map((repo, i) => ({
      repo_name: repo,
      stars: 1000 * (i + 1),
      forks: 100,
      prs: 50,
      issues: 40,
      contributors: 30 + i,
      stars_30d: 10 * (i + 1),
    }));

  // Developer
  if (has("GROUP BY type ORDER BY c DESC"))
    return p.login === KNOWN_DEV
      ? [
          { type: "PushEvent", c: 5000, first_seen: "2011-02-01 10:00:00", last_seen: "2026-02-27 10:00:00" },
          { type: "PullRequestEvent", c: 2400, first_seen: "2012-03-01 10:00:00", last_seen: "2026-02-28 10:00:00" },
        ]
      : [];
  if (has("GROUP BY repo ORDER BY events DESC")) return [{ repo: KNOWN_REPO, events: 3000, prs: 900, pushes: 1100 }];
  if (has("count() AS events") && has("GROUP BY month")) return MONTHS.map((month, i) => ({ month, events: 40 + i }));

  // Free-form SQL from the SQL page and the assistant, after guardSql() has wrapped it.
  if (sql.startsWith("SELECT * FROM (")) {
    if (has("nope")) return { error: UNKNOWN_COLUMN_ERROR, code: "47" };
    return [
      { repo: KNOWN_REPO, stars: 512 },
      { repo: "vuejs/core", stars: 300 },
    ];
  }
  return [];
}

function metaFor(rows) {
  const first = rows[0] || {};
  return Object.entries(first).map(([name, v]) => ({
    name,
    type: typeof v === "number" ? (Number.isInteger(v) ? "UInt64" : "Float64") : "String",
  }));
}

export const mock = {
  readonly: 1, // the public playground is read-only; set to 0 to emulate a writable user
  down: false, // answer every request with HTTP 503
  requests: [],
};

/** Starts the mock on a random port. Returns { url, requests, close }. */
export async function startMockClickHouse() {
  const server = http.createServer(async (req, res) => {
    let sql = "";
    for await (const chunk of req) sql += chunk;
    const url = new URL(req.url, "http://mock");
    const settings = Object.fromEntries([...url.searchParams].filter(([k]) => !k.startsWith("param_")));
    const raw = Object.fromEntries(
      [...url.searchParams].filter(([k]) => k.startsWith("param_")).map(([k, v]) => [k.slice(6), v])
    );
    const params = { ...raw };
    if (raw.repos) params.repos = [...raw.repos.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]);
    mock.requests.push({ sql, params: raw, settings, user: req.headers["x-clickhouse-user"] });

    if (mock.down) {
      res.writeHead(503);
      return res.end("Service unavailable");
    }
    const out = fixtures(sql, params);
    if (out.error) {
      res.writeHead(404, { "X-ClickHouse-Exception-Code": out.code });
      return res.end(out.error);
    }
    const body = JSON.stringify({
      meta: metaFor(out),
      data: out,
      rows: out.length,
      statistics: { elapsed: 0.012, rows_read: 1_250_000, bytes_read: 48_000_000 },
    });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests: mock.requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
