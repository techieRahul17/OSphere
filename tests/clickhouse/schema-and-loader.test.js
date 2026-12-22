// Runs clickhouse/schema.sql, the loader and the API's own queries against a real ClickHouse server.
// Needs OSPHERE_TEST_CLICKHOUSE_URL (an administrator on a throwaway server); skipped without it. CI provides one.
// Everything happens in the database "osphere_test", which is dropped before and after.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHour } from "../../ingest/hours.js";
import { startMockArchive } from "../helpers/mock-ingest.js";
import * as E from "../fixtures/gharchive-events.js";

const url = process.env.OSPHERE_TEST_CLICKHOUSE_URL;
const user = process.env.OSPHERE_TEST_CLICKHOUSE_USER || "default";
const password = process.env.OSPHERE_TEST_CLICKHOUSE_PASSWORD || "";
const skip = url ? false : "OSPHERE_TEST_CLICKHOUSE_URL is not set";
const DB = "osphere_test";

// The server reads its configuration once, at import, and the writer shares code with it: set it before importing either.
Object.assign(process.env, {
  CLICKHOUSE_URL: url ?? "http://127.0.0.1:1",
  CLICKHOUSE_USER: user,
  CLICKHOUSE_PASSWORD: password,
  CLICKHOUSE_DATABASE: DB,
  OSPHERE_DATA_END: "2026-02-11 00:00:00",
  OSPHERE_AI: "off",
  OSPHERE_LOG_REQUESTS: "off",
});
const { createWriter } = await import("../../ingest/writer.js");
const { loadHour, loadRange, findGaps, lastDoneHour, HOUR_TABLES } = await import("../../ingest/loader.js");
const LOADER = "osphere_test_loader";
const LOADER_PASSWORD = "loader-test-only";

const H15 = parseHour("2026-02-10T15");
const H17 = parseHour("2026-02-10T17");
let admin;
let loader;
let archive;

/** The schema's statements, moved to the test database. Role names stay as they are. */
const statements = () =>
  readFileSync(new URL("../../clickhouse/schema.sql", import.meta.url), "utf8")
    .replace(/^\s*--.*$/gm, "")
    .replace(/\bosphere(?=[.;])/g, DB)
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);

const justNow = () => new Date().toISOString().slice(0, 23).replace("T", " ");
const one = async (sql) => (await admin.select(sql))[0];
const totals = async () => ({
  raw: (await one("SELECT count() AS n FROM github_events")).n,
  byActor: (await one("SELECT sum(events) AS n FROM actor_daily")).n,
  stars: (await one("SELECT sum(stars) AS n FROM repo_daily")).n,
  merged: (await one("SELECT sum(prs_merged) AS n FROM repo_daily")).n,
});

before(async () => {
  if (skip) return;
  const root = createWriter({ url, user, password, database: "default" });
  await root.exec(`DROP DATABASE IF EXISTS ${DB} SYNC`);
  for (const sql of statements()) await root.exec(sql);
  await root.exec(`DROP USER IF EXISTS ${LOADER}`);
  await root.exec(`CREATE USER ${LOADER} IDENTIFIED WITH sha256_password BY '${LOADER_PASSWORD}'`);
  await root.exec(`GRANT osphere_loader TO ${LOADER}`);
  await root.exec(`SET DEFAULT ROLE osphere_loader TO ${LOADER}`);
  admin = createWriter({ url, user, password, database: DB });
  loader = createWriter({ url, user: LOADER, password: LOADER_PASSWORD, database: DB });
  const lines = E.ALL.map((e) => JSON.stringify(e));
  archive = await startMockArchive({ "2026-02-10-15": lines, "2026-02-10-16": lines });
});

after(async () => {
  await archive?.close();
  if (!admin) return;
  await admin.exec(`DROP USER IF EXISTS ${LOADER}`);
  await admin.exec(`DROP DATABASE IF EXISTS ${DB} SYNC`);
});

test("the schema can be applied twice", { skip }, async () => {
  for (const sql of statements()) await admin.exec(sql);
});

test("the loader role is enough to load a range, and the log has no gaps", { skip }, async () => {
  const { failed, results } = await loadRange(H15, H17, { writer: loader, archive: archive.url, retries: 0 });
  assert.equal(failed, null);
  assert.deepEqual(
    results.map((r) => r.rows),
    [E.ALL.length, E.ALL.length]
  );
  assert.equal((await findGaps(loader, H15, H17)).missing.length, 0);
  assert.equal(await lastDoneHour(loader), "2026-02-10 16:00:00");
});

test("rollups agree with the raw events", { skip }, async () => {
  const t = await totals();
  const raw = await one(
    "SELECT countIf(event_type = 'WatchEvent') AS stars, countIf(event_type = 'PullRequestEvent' AND merged = 1) AS merged FROM github_events"
  );
  assert.equal(t.raw, E.ALL.length * 2);
  assert.equal(t.byActor, t.raw);
  assert.equal(t.stars, raw.stars);
  assert.equal(t.merged, raw.merged);
  assert.ok(t.stars > 0 && t.merged > 0);
});

test("replaying and repairing an hour leaves every table with the same totals", { skip }, async () => {
  const before = await totals();
  await loadHour(H15, { writer: loader, archive: archive.url, replay: true });
  assert.deepEqual(await totals(), before, "after a replay");

  // An attempt that died after its first batch: logged as started, with rows already in place.
  await loader.insert("ingest_log", [
    { hour: "2026-02-10 15:00:00", status: "started", rows: 0, skipped: 0, at: justNow(), source: "" },
  ]);
  assert.equal((await findGaps(loader, H15, H17)).missing.length, 1, "an interrupted hour is a gap");
  await loadHour(H15, { writer: loader, archive: archive.url });
  assert.deepEqual(await totals(), before, "after a repair");
  assert.equal((await findGaps(loader, H15, H17)).missing.length, 0, "the repaired hour is no longer a gap");
});

test("the loader role can run the coverage check", { skip }, async () => {
  const { checkCoverage } = await import("../../ingest/monitor.js");
  const r = await checkCoverage(loader, parseHour("2026-02-10"));
  assert.equal(r.status, "unknown", "one loaded day has no baseline");
});

test("the loader role cannot drop tables or read other databases", { skip }, async () => {
  for (const table of HOUR_TABLES) await assert.rejects(loader.exec(`DROP TABLE ${table}`), /Not enough privileges/);
  await assert.rejects(loader.exec("CREATE TABLE extra (x UInt8) ENGINE = Memory"), /Not enough privileges/);
});

test("endpoints answer the same from the rollups as from the raw events", { skip }, async () => {
  const Q = await import("../../server/queries.js");
  const repos = ["example/app", "example/other"];
  const calls = {
    trending: (o) => Q.trending(7, o),
    compare: (o) => Q.compare(repos, o),
    repoStars: (o) => Q.repoStars("example/app", o),
    repoFlow: (o) => Q.repoFlow("example/app", o),
  };
  for (const [name, call] of Object.entries(calls)) {
    const [{ statistics: _a, ...raw }, { statistics: _b, ...rolled }] = [
      await call({ rollups: false }),
      await call({ rollups: true }),
    ];
    assert.deepEqual(rolled, raw, name);
  }
  assert.ok((await Q.repoStars("example/app", { rollups: true })).points.length > 0, "there is something to compare");
});

test("every catalog query runs on the owned schema", { skip }, async () => {
  const { createApp } = await import("../../server/app.js");
  const app = createApp();
  await new Promise((r) => app.listen(0, "127.0.0.1", r));
  try {
    const base = `http://127.0.0.1:${app.address().port}`;
    const paths = [
      "/api/health",
      "/api/pulse",
      "/api/coverage",
      "/api/trending?days=7",
      "/api/creators?days=7",
      "/api/search?q=exam",
      "/api/repo/example/app/overview",
      "/api/repo/example/app/stars",
      "/api/repo/example/app/flow",
      "/api/repo/example/app/heatmap",
      "/api/repo/example/app/lifecycle",
      "/api/repo/example/app/bus-factor",
      "/api/repo/example/app/health",
      "/api/repo/example/app/peers",
      "/api/repo/example/app/releases",
      "/api/repo/example/app/star-accounts",
      "/api/repo/example/app/contributors",
      "/api/developer/ana-dev",
      "/api/compare?repos=example/app,example/other",
    ];
    for (const path of paths) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, `${path}: ${await res.text()}`);
    }
    const trending = await (await fetch(`${base}/api/trending?days=7`)).json();
    assert.equal(trending.repos[0].repo, "example/app");
  } finally {
    await new Promise((r) => app.close(r));
  }
});

/** Writes events with only the fields the pull request metrics read. */
const addEvents = (repo, events) =>
  admin.insert(
    "github_events",
    events.map(([created_at, event_type, action, number, actor_login]) => ({
      file_time: created_at.slice(0, 13) + ":00:00",
      created_at,
      event_type,
      action,
      number,
      actor_login,
      repo_name: repo,
    }))
  );

test("the lifecycle measures known timelines exactly", { skip }, async () => {
  const { repoLifecycle } = await import("../../server/queries.js");
  const events = [];
  // Pull requests 1 to 5: opened at 00:00, reviewed after n hours, merged after 2n hours.
  for (let n = 1; n <= 5; n++) {
    events.push(
      ["2026-01-10 00:00:00", "PullRequestEvent", "opened", n, `author-${n}`],
      ["2026-01-10 00:10:00", "PullRequestReviewEvent", "created", n, `author-${n}`], // own review
      ["2026-01-10 00:20:00", "PullRequestReviewEvent", "created", n, "Copilot"], // automation
      [`2026-01-10 0${n}:00:00`, "PullRequestReviewCommentEvent", "created", n, "reviewer"],
      [`2026-01-10 0${n}:30:00`, "PullRequestReviewEvent", "created", n, "second-reviewer"],
      [`2026-01-10 ${String(2 * n).padStart(2, "0")}:00:00`, "PullRequestEvent", "merged", n, "merger"]
    );
  }
  events.push(
    ["2026-01-11 00:00:00", "PullRequestEvent", "merged", 6, "merger"], // its opening is missing
    ["2026-01-11 00:00:00", "PullRequestEvent", "opened", 7, "dependabot[bot]"],
    ["2026-01-11 01:00:00", "PullRequestEvent", "merged", 7, "merger"]
  );
  await addEvents("example/timeline", events);
  const { points, year } = await repoLifecycle("example/timeline");
  const { month, ...january } = points.at(-2);
  assert.equal(month, "2026-01-01");
  assert.deepEqual(january, {
    merged: 6,
    merge_sample: 5,
    merge_p50_hours: 6,
    merge_p90_hours: 10,
    review_sample: 5,
    review_p50_hours: 3,
    review_p90_hours: 5,
  });
  assert.deepEqual(year, january);
});

test("the bus factor counts merged pull requests per person over 12 months", { skip }, async () => {
  const { repoBusFactor } = await import("../../server/queries.js");
  // January 2026: ana 10, ben 6, cy 4, dee 4, automation 30. March 2025 is the first month inside the window
  // that ends in February 2026; February 2025 is outside it.
  const plan = [
    ["ana", 10, "2026-01-10"],
    ["ben", 6, "2026-01-10"],
    ["cy", 4, "2025-03-10"],
    ["dee", 4, "2025-02-10"],
    ["Copilot", 30, "2026-01-10"],
  ];
  let number = 0;
  const events = plan.flatMap(([login, count, day]) =>
    Array.from({ length: count }, () => {
      number++;
      return [
        [`${day} 08:00:00`, "PullRequestEvent", "opened", number, login],
        [`${day} 09:00:00`, "PullRequestEvent", "merged", number, "merger"],
      ];
    }).flat()
  );
  await addEvents("example/team", events);
  const { points, leaders } = await repoBusFactor("example/team");
  assert.deepEqual(points.at(-1), {
    month: "2026-02-01",
    merged: 20,
    people: 3,
    bus_factor: 1,
    top1: 0.5,
    top3: 1,
    top5: 1,
  });
  assert.deepEqual(leaders, [
    { login: "ana", merged: 10 },
    { login: "ben", merged: 6 },
    { login: "cy", merged: 4 },
  ]);
  const january = points.at(-2); // looks back to February 2025, so dee counts too
  assert.equal(january.merged, 24);
  assert.equal(january.bus_factor, 2);
});

test(
  "the health score inputs count known pull requests and releases, and the published query agrees",
  { skip },
  async () => {
    const { repoHealth } = await import("../../server/queries.js");
    const { query } = await import("../../server/clickhouse.js");
    const { guardSql } = await import("../../server/sqlGuard.js");
    const events = [];
    // 20 pull requests by two people: opened at 08:00, reviewed at 10:00, merged at 12:00.
    for (let i = 1; i <= 20; i++)
      events.push(
        ["2026-01-10 08:00:00", "PullRequestEvent", "opened", i, i <= 12 ? "ana" : "ben"],
        ["2026-01-10 10:00:00", "PullRequestReviewEvent", "created", i, "reviewer"],
        ["2026-01-10 12:00:00", "PullRequestEvent", "merged", i, "merger"]
      );
    events.push(
      // Closed without a merge; then the same during the weeks without merge data, which is left out.
      ["2026-01-11 08:00:00", "PullRequestEvent", "opened", 21, "ana"],
      ["2026-01-12 08:00:00", "PullRequestEvent", "closed", 21, "ana"],
      ["2025-11-01 08:00:00", "PullRequestEvent", "opened", 22, "ana"],
      ["2025-11-02 08:00:00", "PullRequestEvent", "closed", 22, "ana"],
      // Automation counts nowhere.
      ["2026-01-11 08:00:00", "PullRequestEvent", "opened", 23, "dependabot[bot]"],
      ["2026-01-12 08:00:00", "PullRequestEvent", "closed", 23, "merger"],
      // Someone from the year before.
      ["2024-06-01 08:00:00", "PullRequestEvent", "opened", 24, "cy"],
      // Two releases on one day and one on another.
      ["2026-01-15 08:00:00", "ReleaseEvent", "published", 0, "ana"],
      ["2026-01-15 09:00:00", "ReleaseEvent", "published", 0, "ana"],
      ["2026-01-20 08:00:00", "ReleaseEvent", "published", 0, "ana"]
    );
    await addEvents("example/healthy", events);
    const health = await repoHealth("example/healthy");
    assert.deepEqual(health.inputs, {
      reviewed: 20,
      review_hours: 2,
      merged_rated: 20,
      closed_rated: 1,
      people: 2,
      people_before: 1,
      merged: 20,
      bus_factor: 1,
      release_days: 2,
      release_days_before: 0,
    });
    assert.equal(health.reason, null);
    const [row] = (await query(guardSql(health.sql))).data;
    assert.equal(Number(row.merged_rated), 20);
    assert.equal(Number(row.release_days), 2);

    // Releases alone still count when there are no pull requests.
    await addEvents("example/releases-only", [["2026-01-15 08:00:00", "ReleaseEvent", "published", 0, "ana"]]);
    const releases = await repoHealth("example/releases-only");
    assert.equal(releases.inputs.release_days, 1);
    assert.equal(releases.reason, "few_merges");
  }
);

test("single-use accounts are those with one day and at most two events in all repositories", { skip }, async () => {
  const { repoStarAccounts } = await import("../../server/queries.js");
  const stars = [];
  const elsewhere = [];
  for (let i = 0; i < 40; i++) {
    stars.push([`2026-01-10 08:00:00`, "WatchEvent", "started", 0, `gazer-${i}`]);
    if (i < 10) elsewhere.push([`2026-01-10 09:00:00`, "ForkEvent", "none", 0, `gazer-${i}`]); // still single-use
    if (i >= 30) elsewhere.push([`2024-05-01 09:00:00`, "WatchEvent", "started", 0, `gazer-${i}`]); // older account
  }
  // Starred before the window and again in it: counted when first starred, so not here.
  stars.push(
    ["2024-06-01 08:00:00", "WatchEvent", "started", 0, "again"],
    ["2026-01-11 08:00:00", "WatchEvent", "started", 0, "again"]
  );
  await addEvents("example/starred", stars);
  await addEvents("example/other", elsewhere);
  const { points } = await repoStarAccounts("example/starred");
  const january = points.at(-2);
  assert.equal(january.sampled, 40);
  assert.equal(january.share, 0.75);
  assert.equal(january.stars, 41);
});

test("release tags are told apart from pre-releases", { skip }, async () => {
  const { repoReleases } = await import("../../server/queries.js");
  const release = (day, tag) => ({
    file_time: `${day} 08:00:00`,
    created_at: `${day} 08:00:00`,
    event_type: "ReleaseEvent",
    action: "published",
    actor_login: "ana",
    repo_name: "example/releases",
    release_tag_name: tag,
  });
  await admin.insert("github_events", [
    release("2026-01-01", "v1.0.0"),
    release("2026-01-01", "devtools@2.1.0"), // "dev" inside a word is not a pre-release
    release("2026-01-05", "v1.1.0-rc.1"),
    release("2026-01-06", "v1.1.0-canary.67"),
    release("2026-01-07", "nightly-2026-01-07"),
    release("2026-01-08", "v1.1.0b1"),
    release("2026-01-11", "v1.1.0"),
  ]);
  const { points, releases } = await repoReleases("example/releases");
  assert.deepEqual(points.at(-2), { month: "2026-01-01", stable_days: 3, prerelease_days: 3 });
  assert.deepEqual(releases.at(-1).tags, ["devtools@2.1.0", "v1.0.0"]);
});

test("peers are the repositories nearest in stars, without the repository itself", { skip }, async () => {
  const { repoPeers } = await import("../../server/queries.js");
  const stars = (repo, count) =>
    addEvents(
      repo,
      Array.from({ length: count }, (_, i) => ["2026-01-10 08:00:00", "WatchEvent", "started", 0, `${repo}-${i}`])
    );
  await Promise.all([
    stars("peer/self", 100),
    stars("peer/half", 50),
    stars("peer/double", 200),
    stars("peer/far", 500),
  ]);
  const { peers, metrics } = await repoPeers("peer/self");
  assert.equal(peers.stars_max, 200);
  assert.equal(peers.stars_min >= 25, true);
  const rank = metrics.find((m) => m.id === "stars");
  assert.equal(rank.value, 100);
  assert.ok(rank.percentile > 0 && rank.percentile < 100);
});
