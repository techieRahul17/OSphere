// The OSphere query catalog. Every query is parameterized; nothing user-supplied is concatenated into SQL.
import { encodeParam, query } from "./clickhouse.js";
import { healthScore } from "./health.js";
import { config } from "./config.js";

/** True for accounts that are people, as far as the name tells. Copilot reviews and opens pull requests without a "[bot]" suffix. */
const isPerson = (column) =>
  `${column} NOT LIKE '%[bot]' AND ${column} NOT ILIKE '%-bot' AND ${column} NOT IN ('robot-clickhouse', 'dependabot', 'renovate', 'Copilot')`;
const BOT_FILTER = isPerson("actor_login");
const CONTRIB_EVENTS =
  "('PushEvent','PullRequestEvent','IssuesEvent','IssueCommentEvent','PullRequestReviewEvent','PullRequestReviewCommentEvent')";

let endCache = null;
/** The analytics "now", as 'YYYY-MM-DD hh:mm:ss' (UTC). */
export async function dataEnd() {
  if (config.dataEnd !== "auto") return config.dataEnd;
  if (endCache && endCache.expires > Date.now()) return endCache.value;
  const r = await query("SELECT toString(max(created_at) + 1) AS e FROM github_events", {}, { cache: false });
  endCache = { value: r.data[0].e, expires: Date.now() + 10 * 60 * 1000 };
  return endCache.value;
}

const n = (v) => Number(v) || 0;
// How GH Archive records a merged pull request changed in 2025 (docs/data-notes.md):
// - until 2025-10-08: action 'closed' with merged_at set (the `merged` flag itself is empty after 2023);
// - from 2025-12-02: a separate action 'merged'.
// Between the two dates the source has no merge signal at all, so merged counts there are zero.
export const MERGED_PR = "(action = 'merged' OR (action = 'closed' AND (merged = 1 OR merged_at > toDateTime(86400))))";
/** Days without any merge signal in the source, as [from, to). */
export const MERGE_GAP = Object.freeze({ from: "2025-10-09", to: "2025-12-02" });

/**
 * Known changes in the source, oldest first, as described in docs/data-notes.md. `to` is null while a change
 * lasts. `affects` says whether counts or only some columns are affected; charts of counts mark the former.
 */
export const SOURCE_NOTES = Object.freeze([
  Object.freeze({
    from: MERGE_GAP.from,
    to: null,
    affects: "columns",
    title: "Trimmed payloads",
    detail: "Pull request titles, labels and sizes, and push sizes, are empty from this date.",
  }),
  Object.freeze({
    from: MERGE_GAP.from,
    to: MERGE_GAP.to,
    affects: "counts",
    title: "No merge data",
    detail:
      "GH Archive records no pull request merges in this period. From 2 December 2025 merges are a separate event.",
  }),
  Object.freeze({
    from: "2026-03-01",
    to: null,
    affects: "counts",
    title: "Thinner event feed",
    detail:
      "GitHub's public event feed carries far fewer stars, forks and pull requests from March 2026, and fewer events of every kind from October 2026. Counts after this date are not comparable with earlier ones.",
  }),
]);

// Reading from the daily rollups (config.rollups). Rules that keep the numbers equal to the raw table's:
// - always sum(), because rows of one key may not be merged yet;
// - bound windows by file_time, the archive hour, so a data end within a day still works;
// - qualify columns (r.stars): an alias with the same name would otherwise be read inside the aggregate;
// - anything counted by unique account still comes from the raw table, since rollups hold event counts.
const ROLLUP_WINDOW = `r.day >= toDate({end:DateTime} - INTERVAL {days:UInt16} DAY)
       AND r.file_time >= toStartOfHour({end:DateTime} - INTERVAL {days:UInt16} DAY) AND r.file_time < {end:DateTime}`;
/** Trending candidates taken from the rollup. An account can star twice, so the final order needs some slack. */
const TRENDING_CANDIDATES = 500;

// ---------------------------------------------------------------- Explore

export async function pulse() {
  const end = await dataEnd();
  const [series, totals] = await Promise.all([
    query(
      `SELECT toStartOfHour(created_at) AS t, toString(event_type) AS type, count() AS c
       FROM github_events
       WHERE created_at >= {end:DateTime} - INTERVAL 24 HOUR AND created_at < {end:DateTime}
         AND event_type IN ('WatchEvent','ForkEvent','PullRequestEvent','PushEvent','IssuesEvent','IssueCommentEvent','ReleaseEvent')
       GROUP BY t, type ORDER BY t`,
      { end }
    ),
    query(
      `SELECT count() AS events, uniq(actor_login) AS developers, uniq(repo_name) AS repos,
              countIf(event_type = 'WatchEvent') AS stars,
              countIf(event_type = 'PullRequestEvent' AND action = 'opened') AS prs,
              countIf(event_type = 'PushEvent') AS pushes
       FROM github_events
       WHERE created_at >= {end:DateTime} - INTERVAL 24 HOUR AND created_at < {end:DateTime}`,
      { end }
    ),
  ]);
  return { end, series: series.data, totals: totals.data[0], statistics: totals.statistics };
}

export async function trending(days, { rollups = config.rollups } = {}) {
  const end = await dataEnd();
  const candidates = rollups
    ? `AND repo_name IN (
         SELECT r.repo_name FROM repo_daily AS r WHERE ${ROLLUP_WINDOW}
         GROUP BY r.repo_name ORDER BY sum(r.stars) DESC LIMIT ${TRENDING_CANDIDATES}
       )`
    : "";
  const top = await query(
    `SELECT repo_name, uniq(actor_login) AS stars
     FROM github_events
     WHERE event_type = 'WatchEvent'
       AND created_at >= {end:DateTime} - INTERVAL {days:UInt16} DAY AND created_at < {end:DateTime}
       ${candidates}
     GROUP BY repo_name ORDER BY stars DESC, repo_name LIMIT 25`,
    { end, days }
  );
  const repos = top.data.map((r) => r.repo_name);
  if (!repos.length) return { end, days, repos: [] };

  const detail = await query(
    rollups
      ? `SELECT r.repo_name AS repo_name, toString(r.day) AS d,
                sum(r.stars) AS stars, sum(r.forks) AS forks, sum(r.prs_opened) AS prs
         FROM repo_daily AS r
         WHERE r.repo_name IN {repos:Array(String)} AND ${ROLLUP_WINDOW}
         GROUP BY repo_name, d ORDER BY d`
      : `SELECT repo_name, toString(toDate(created_at)) AS d,
                countIf(event_type = 'WatchEvent') AS stars,
                countIf(event_type = 'ForkEvent') AS forks,
                countIf(event_type = 'PullRequestEvent' AND action = 'opened') AS prs
         FROM github_events
         WHERE repo_name IN {repos:Array(String)}
           AND created_at >= {end:DateTime} - INTERVAL {days:UInt16} DAY AND created_at < {end:DateTime}
         GROUP BY repo_name, d ORDER BY d`,
    { end, days, repos }
  );

  const byRepo = new Map(repos.map((r) => [r, { forks: 0, prs: 0, daily: new Map() }]));
  for (const row of detail.data) {
    const e = byRepo.get(row.repo_name);
    e.forks += n(row.forks);
    e.prs += n(row.prs);
    e.daily.set(row.d, n(row.stars));
  }
  const dates = dateRange(end, days);
  return {
    end,
    days,
    statistics: top.statistics,
    repos: top.data.map((r) => {
      const e = byRepo.get(r.repo_name);
      return {
        repo: r.repo_name,
        stars: n(r.stars),
        forks: e.forks,
        prs: e.prs,
        spark: dates.map((d) => e.daily.get(d) || 0),
      };
    }),
  };
}

/** Owners (people or orgs) whose repositories gained the most stars: a bot-resistant "who's hot" signal. */
export async function risingCreators(days) {
  const end = await dataEnd();
  const r = await query(
    `SELECT splitByChar('/', repo)[1] AS owner, sum(s) AS stars, count() AS repos, argMax(repo, s) AS top_repo
     FROM (
       SELECT repo_name AS repo, uniq(actor_login) AS s
       FROM github_events
       WHERE event_type = 'WatchEvent'
         AND created_at >= {end:DateTime} - INTERVAL {days:UInt16} DAY AND created_at < {end:DateTime}
       GROUP BY repo HAVING s >= 5
     )
     GROUP BY owner ORDER BY stars DESC LIMIT 12`,
    { end, days }
  );
  return {
    end,
    days,
    creators: r.data.map((c) => ({ owner: c.owner, stars: n(c.stars), repos: n(c.repos), top_repo: c.top_repo })),
  };
}

export async function search(q) {
  const like = "%" + q.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
  const [repos, devs] = await Promise.all([
    query(
      `SELECT repo_name AS name, count() AS stars
       FROM github_events WHERE event_type = 'WatchEvent' AND repo_name ILIKE {like:String}
       GROUP BY name ORDER BY stars DESC LIMIT 8`,
      { like }
    ),
    query(
      `SELECT actor_login AS name, count() AS prs
       FROM github_events WHERE event_type = 'PullRequestEvent' AND action = 'opened' AND actor_login ILIKE {like:String}
       GROUP BY name ORDER BY prs DESC LIMIT 5`,
      { like }
    ),
  ]);
  return {
    repos: repos.data.map((r) => ({ name: r.name, stars: n(r.stars) })),
    developers: devs.data.map((d) => ({ name: d.name, prs: n(d.prs) })),
  };
}

// ---------------------------------------------------------------- Repository

/** Finds the canonical casing of a repo name ("facebook/REACT" -> "facebook/react"). */
export async function resolveRepo(name) {
  const r = await query(
    `SELECT repo_name FROM github_events
     WHERE event_type = 'WatchEvent' AND lower(repo_name) = lower({name:String})
     GROUP BY repo_name ORDER BY count() DESC LIMIT 1`,
    { name }
  );
  return r.data[0]?.repo_name || null;
}

export async function repoOverview(repo) {
  const end = await dataEnd();
  const r = await query(
    `SELECT countIf(event_type = 'WatchEvent') AS stars,
            countIf(event_type = 'ForkEvent') AS forks,
            countIf(event_type = 'PullRequestEvent' AND action = 'opened') AS prs_opened,
            countIf(event_type = 'PullRequestEvent' AND ${MERGED_PR}) AS prs_merged,
            countIf(event_type = 'IssuesEvent' AND action = 'opened') AS issues_opened,
            countIf(event_type = 'IssuesEvent' AND action = 'closed') AS issues_closed,
            countIf(event_type = 'ReleaseEvent') AS releases,
            uniqIf(actor_login, event_type IN ${CONTRIB_EVENTS}) AS contributors,
            countIf(event_type = 'WatchEvent' AND created_at >= {end:DateTime} - INTERVAL 30 DAY) AS stars_30d,
            countIf(event_type = 'WatchEvent' AND created_at >= {end:DateTime} - INTERVAL 60 DAY
                    AND created_at < {end:DateTime} - INTERVAL 30 DAY) AS stars_prev_30d,
            uniqIf(actor_login, event_type IN ${CONTRIB_EVENTS} AND created_at >= {end:DateTime} - INTERVAL 30 DAY) AS contributors_30d,
            toString(min(created_at)) AS first_seen,
            toString(max(created_at)) AS last_seen
     FROM github_events
     WHERE repo_name = {repo:String} AND created_at < {end:DateTime}`,
    { repo, end }
  );
  const o = r.data[0];
  const empty = n(o.stars) + n(o.forks) + n(o.prs_opened) + n(o.contributors) === 0;
  const out = { repo, end, found: !empty, statistics: r.statistics };
  for (const [k, v] of Object.entries(o)) out[k] = k.endsWith("_seen") ? v : n(v);
  return out;
}

export async function repoStars(repo, { rollups = config.rollups } = {}) {
  const end = await dataEnd();
  const r = await query(
    `SELECT toString(m) AS month, s AS stars, sum(s) OVER (ORDER BY m) AS total
     FROM (
       ${
         rollups
           ? `SELECT toStartOfMonth(r.day) AS m, sum(r.stars) AS s
              FROM repo_daily AS r
              WHERE r.repo_name = {repo:String} AND r.file_time < {end:DateTime}
              GROUP BY m HAVING s > 0`
           : `SELECT toStartOfMonth(created_at) AS m, count() AS s
              FROM github_events
              WHERE repo_name = {repo:String} AND event_type = 'WatchEvent' AND created_at < {end:DateTime}
              GROUP BY m`
       }
     ) ORDER BY m`,
    { repo, end }
  );
  return { repo, points: r.data.map((p) => ({ month: p.month, stars: n(p.stars), total: n(p.total) })) };
}

export async function repoFlow(repo, { rollups = config.rollups } = {}) {
  const end = await dataEnd();
  const r = await query(
    rollups
      ? `SELECT toString(toStartOfMonth(r.day)) AS month,
                sum(r.prs_opened) AS prs_opened, sum(r.prs_merged) AS prs_merged,
                sum(r.issues_opened) AS issues_opened, sum(r.issues_closed) AS issues_closed
         FROM repo_daily AS r
         WHERE r.repo_name = {repo:String} AND r.day >= toStartOfMonth({end:DateTime} - INTERVAL 24 MONTH)
           AND r.file_time < {end:DateTime}
         GROUP BY month HAVING prs_opened + prs_merged + issues_opened + issues_closed > 0
         ORDER BY month`
      : `SELECT toString(toStartOfMonth(created_at)) AS month,
            countIf(event_type = 'PullRequestEvent' AND action = 'opened') AS prs_opened,
            countIf(event_type = 'PullRequestEvent' AND ${MERGED_PR}) AS prs_merged,
            countIf(event_type = 'IssuesEvent' AND action = 'opened') AS issues_opened,
            countIf(event_type = 'IssuesEvent' AND action = 'closed') AS issues_closed
     FROM github_events
     WHERE repo_name = {repo:String} AND event_type IN ('PullRequestEvent', 'IssuesEvent')
       AND created_at >= toStartOfMonth({end:DateTime} - INTERVAL 24 MONTH) AND created_at < {end:DateTime}
     GROUP BY month ORDER BY month`,
    { repo, end }
  );
  return {
    repo,
    points: r.data.map((p) => ({
      month: p.month,
      prs_opened: n(p.prs_opened),
      prs_merged: n(p.prs_merged),
      issues_opened: n(p.issues_opened),
      issues_closed: n(p.issues_closed),
    })),
  };
}

export async function repoHeatmap(repo) {
  const end = await dataEnd();
  const r = await query(
    `SELECT toDayOfWeek(created_at) AS dow, toHour(created_at) AS hour, count() AS c
     FROM github_events
     WHERE repo_name = {repo:String} AND event_type IN ${CONTRIB_EVENTS}
       AND created_at >= {end:DateTime} - INTERVAL 365 DAY AND created_at < {end:DateTime}
     GROUP BY dow, hour`,
    { repo, end }
  );
  return { repo, cells: r.data.map((c) => [n(c.hour), n(c.dow) - 1, n(c.c)]) }; // dow 0 = Monday
}

export async function repoContributors(repo) {
  const end = await dataEnd();
  const r = await query(
    `SELECT actor_login AS login,
            countIf(event_type = 'PullRequestEvent' AND action = 'opened') AS prs,
            countIf(event_type = 'PushEvent') AS pushes,
            countIf(event_type IN ('PullRequestReviewEvent', 'PullRequestReviewCommentEvent')) AS reviews,
            countIf(event_type = 'IssueCommentEvent') AS comments
     FROM github_events
     WHERE repo_name = {repo:String} AND event_type IN ${CONTRIB_EVENTS}
       AND created_at >= {end:DateTime} - INTERVAL 365 DAY AND created_at < {end:DateTime}
       AND ${BOT_FILTER}
     GROUP BY login
     ORDER BY prs * 3 + reviews * 2 + pushes + comments DESC
     LIMIT 12`,
    { repo, end }
  );
  return {
    repo,
    contributors: r.data.map((c) => ({
      login: c.login,
      prs: n(c.prs),
      pushes: n(c.pushes),
      reviews: n(c.reviews),
      comments: n(c.comments),
    })),
  };
}

/**
 * One row per pull request of a repository: who opened it, and when it was opened, first reviewed by another
 * person, and merged. Events are matched by number. Times are 1970 when the feed has no such event, which is
 * common since mid-2025 (docs/data-notes.md), so callers must check for them.
 */
const PULL_REQUESTS = `
  SELECT number,
         argMinIf(actor_login, created_at, event_type = 'PullRequestEvent' AND action = 'opened') AS author,
         minIf(created_at, event_type = 'PullRequestEvent' AND action = 'opened') AS opened_time,
         minIf(created_at, event_type = 'PullRequestEvent' AND ${MERGED_PR}) AS merged_time,
         arraySort(groupArrayIf((created_at, actor_login), event_type != 'PullRequestEvent' AND ${BOT_FILTER})) AS reviews,
         arrayFirst(r -> r.2 != author, reviews).1 AS reviewed_time
  FROM github_events
  WHERE event_type IN ('PullRequestEvent', 'PullRequestReviewEvent', 'PullRequestReviewCommentEvent')
    AND repo_name = {repo:String} AND created_at < {end:DateTime}
  GROUP BY number`;
const SEEN = "> toDateTime(86400)";

/** Fewer pull requests than this give no median: one slow review would decide it. */
export const MIN_LIFECYCLE_SAMPLE = 5;

/** First day of each of the last `count` months that have data before `end`, oldest first. */
export function monthsBefore(end, count) {
  const last = new Date(Date.parse(end.replace(" ", "T") + "Z") - 1000);
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() - (count - 1 - i), 1)).toISOString().slice(0, 10)
  );
}

/** Time to first review and time to merge, counted in the month the review or merge happened. */
export async function repoLifecycle(repo) {
  const end = await dataEnd();
  const months = monthsBefore(end, 24);
  const r = await query(
    `SELECT kind, bucket, count() AS total, countIf(hours >= 0) AS sample,
            quantileExactIf(0.5)(hours, hours >= 0) AS p50, quantileExactIf(0.9)(hours, hours >= 0) AS p90
     FROM (
       SELECT step.1 AS kind, step.2 AS happened, step.3 AS hours,
              arrayJoin(if(happened >= {end:DateTime} - INTERVAL 365 DAY,
                           [toString(toStartOfMonth(happened)), 'year'], [toString(toStartOfMonth(happened))])) AS bucket
       FROM (
         SELECT arrayJoin([
                  ('merge', merged_time, if(opened_time ${SEEN}, dateDiff('second', opened_time, merged_time) / 3600, -1)),
                  ('review', reviewed_time, if(opened_time ${SEEN}, dateDiff('second', opened_time, reviewed_time) / 3600, -1))
                ]) AS step
         FROM (${PULL_REQUESTS})
         WHERE ${isPerson("author")}
       )
       WHERE happened >= {from:DateTime} AND happened < {end:DateTime}
     )
     GROUP BY kind, bucket`,
    { repo, end, from: `${months[0]} 00:00:00` }
  );
  const rows = new Map(r.data.map((row) => [`${row.kind} ${row.bucket}`, row]));
  const hours = (row, key) => (n(row.sample) >= MIN_LIFECYCLE_SAMPLE ? Number(n(row[key]).toFixed(2)) : null);
  const summary = (bucket) => {
    const merge = rows.get(`merge ${bucket}`) || {};
    const review = rows.get(`review ${bucket}`) || {};
    return {
      merged: n(merge.total),
      merge_sample: n(merge.sample),
      merge_p50_hours: hours(merge, "p50"),
      merge_p90_hours: hours(merge, "p90"),
      review_sample: n(review.sample),
      review_p50_hours: hours(review, "p50"),
      review_p90_hours: hours(review, "p90"),
    };
  };
  return { repo, end, year: summary("year"), points: months.map((month) => ({ month, ...summary(month) })) };
}

/** Below this many merged pull requests in 12 months, one more merge would change the answer. */
export const MIN_BUS_FACTOR_SAMPLE = 20;

/**
 * How concentrated merged work is. Each month looks back over 12 calendar months: the share of merged pull
 * requests opened by the top 1, 3 and 5 people, and the bus factor, the fewest people who opened half of them.
 */
export async function repoBusFactor(repo) {
  const end = await dataEnd();
  const months = monthsBefore(end, 24);
  const r = await query(
    `SELECT toString(month) AS window_end, sum(merges) AS merged, count() AS people,
            arrayReverseSort(groupArray((merges, author))) AS ranked,
            arrayMap(a -> a.1, ranked) AS counts,
            arrayFirstIndex(running -> running * 2 >= merged, arrayCumSum(counts)) AS bus_factor,
            arraySum(arraySlice(counts, 1, 1)) AS top1,
            arraySum(arraySlice(counts, 1, 3)) AS top3,
            arraySum(arraySlice(counts, 1, 5)) AS top5,
            arrayMap(a -> a.2, arraySlice(ranked, 1, 5)) AS leaders,
            arraySlice(counts, 1, 5) AS leader_merges
     FROM (
       SELECT arrayJoin(arrayMap(i -> addMonths(toStartOfMonth(merged_time), i), range(12))) AS month,
              author, count() AS merges
       FROM (${PULL_REQUESTS})
       WHERE merged_time ${SEEN} AND author != '' AND ${isPerson("author")}
       GROUP BY month, author
     )
     WHERE month >= {from:Date} AND month <= {to:Date}
     GROUP BY month ORDER BY month`,
    { repo, end, from: months[0], to: months.at(-1) }
  );
  const rows = new Map(r.data.map((row) => [row.window_end, row]));
  const points = months.map((month) => {
    const row = rows.get(month) || {};
    const merged = n(row.merged);
    const enough = merged >= MIN_BUS_FACTOR_SAMPLE;
    const share = (v) => (enough ? Number((n(v) / merged).toFixed(3)) : null);
    return {
      month,
      merged,
      people: n(row.people),
      bus_factor: enough ? n(row.bus_factor) : null,
      top1: share(row.top1),
      top3: share(row.top3),
      top5: share(row.top5),
    };
  });
  const now = rows.get(months.at(-1));
  const leaders =
    points.at(-1).bus_factor === null
      ? []
      : now.leaders.map((login, i) => ({ login, merged: n(now.leader_merges[i]) }));
  return { repo, end, points, leaders };
}

/**
 * Raw inputs of the health score, one row per repository, over the 365 days before `end`. Pull request inputs
 * cover pull requests opened by people. The merge rate skips the weeks when the source recorded no merges, because
 * closed pull requests in those weeks may have been merged. Release days count days, so a repository that publishes
 * 50 packages at once is not 50 times healthier.
 */
export const HEALTH_INPUTS = `
SELECT repo, reviewed, review_hours, merged_rated, closed_rated, people, people_before,
       merged, bus_factor, release_days, release_days_before
FROM (
  SELECT repo,
         countIf(reviewed_time >= {from:DateTime}) AS reviewed,
         quantileExactIf(0.5)(dateDiff('second', opened_time, reviewed_time) / 3600, reviewed_time >= {from:DateTime}) AS review_hours,
         countIf(merged_time >= {from:DateTime} AND NOT (merged_time >= {gap_from:DateTime} AND merged_time < {gap_to:DateTime})) AS merged_rated,
         countIf(merged_time <= toDateTime(86400) AND closed_time >= {from:DateTime}
                 AND NOT (closed_time >= {gap_from:DateTime} AND closed_time < {gap_to:DateTime})) AS closed_rated,
         uniqExactIf(author, opened_time >= {from:DateTime}) AS people,
         uniqExactIf(author, opened_time >= {before:DateTime} AND opened_time < {from:DateTime}) AS people_before,
         countIf(merged_time >= {from:DateTime}) AS merged,
         arrayReverseSort(mapValues(sumMapIf(map(author, 1), merged_time >= {from:DateTime}))) AS merges_per_person,
         arrayFirstIndex(running -> running * 2 >= merged, arrayCumSum(merges_per_person)) AS bus_factor
  FROM (
    SELECT repo_name AS repo, number,
           argMinIf(actor_login, created_at, event_type = 'PullRequestEvent' AND action = 'opened') AS author,
           minIf(created_at, event_type = 'PullRequestEvent' AND action = 'opened') AS opened_time,
           minIf(created_at, event_type = 'PullRequestEvent' AND ${MERGED_PR}) AS merged_time,
           maxIf(created_at, event_type = 'PullRequestEvent' AND action = 'closed') AS closed_time,
           arraySort(groupArrayIf((created_at, actor_login), event_type != 'PullRequestEvent' AND ${BOT_FILTER})) AS reviews,
           arrayFirst(r -> r.2 != author, reviews).1 AS reviewed_time
    FROM github_events
    WHERE event_type IN ('PullRequestEvent', 'PullRequestReviewEvent', 'PullRequestReviewCommentEvent')
      AND repo_name IN {repos:Array(String)} AND created_at < {end:DateTime}
    GROUP BY repo, number
    HAVING author != '' AND ${isPerson("author")}
  )
  GROUP BY repo
) AS pulls
FULL JOIN (
  SELECT repo_name AS repo,
         uniqExactIf(toDate(created_at), created_at >= {from:DateTime}) AS release_days,
         uniqExactIf(toDate(created_at), created_at < {from:DateTime}) AS release_days_before
  FROM github_events
  WHERE event_type = 'ReleaseEvent' AND repo_name IN {repos:Array(String)}
    AND created_at >= {before:DateTime} AND created_at < {end:DateTime}
  GROUP BY repo
) AS releases USING (repo)`;

/** Parameters of HEALTH_INPUTS for windows that finish at `end`. */
export function healthParams(repos, end) {
  const daysEarlier = (days) =>
    new Date(Date.parse(end.replace(" ", "T") + "Z") - days * 86400e3).toISOString().slice(0, 19).replace("T", " ");
  return {
    repos,
    end,
    from: daysEarlier(365),
    before: daysEarlier(730),
    gap_from: `${MERGE_GAP.from} 00:00:00`,
    gap_to: `${MERGE_GAP.to} 00:00:00`,
  };
}

/** The same query with its values written in, for people to run and change on the SQL page. Never executed here. */
export function readableSql(sql, params) {
  return sql.trim().replace(/\{(\w+):([^}]+)\}/g, (_, name, type) => {
    const value = encodeParam(params[name]);
    return type === "DateTime" ? `toDateTime('${value}')` : value;
  });
}

/** Health score from 0 to 100 with every input. docs/health-score.md explains it. */
export async function repoHealth(repo) {
  const end = await dataEnd();
  const params = healthParams([repo], end);
  const r = await query(HEALTH_INPUTS, params);
  const row = r.data[0] || {};
  const inputs = Object.fromEntries(
    [
      "reviewed",
      "review_hours",
      "merged_rated",
      "closed_rated",
      "people",
      "people_before",
      "merged",
      "bus_factor",
      "release_days",
      "release_days_before",
    ].map((key) => [key, n(row[key])])
  );
  inputs.review_hours = Number(inputs.review_hours.toFixed(2));
  return { repo, end, ...healthScore(inputs), inputs, sql: readableSql(HEALTH_INPUTS, params) };
}

/** Stargazers looked up per repository. A sample this size puts the yearly share within about 1.5 points. */
const STAR_SAMPLE = 5000;
/** A month stands out with at least this many sampled accounts, this share, and this many times the GitHub share. */
export const STAR_FLAG = Object.freeze({ sampled: 30, share: 0.25, times: 4 });

/** True for an account whose whole public history is one day with one or two events. */
const SINGLE_USE = "events <= 2 AND active_days = 1";

/**
 * Share of stars from single-use accounts, per month, next to the same share across GitHub. The comparison matters:
 * a new account looks single-use until it does something else, so the share rises towards the end for everyone.
 */
export async function repoStarAccounts(repo) {
  const end = await dataEnd();
  const months = monthsBefore(end, 12);
  const from = `${months[0]} 00:00:00`;
  const [sample, github, totals] = await Promise.all([
    query(
      `SELECT toString(toStartOfMonth(starred)) AS month, count() AS sampled, countIf(${SINGLE_USE}) AS single_use
       FROM (
         SELECT actor_login, count() AS events, uniqExact(toDate(created_at)) AS active_days,
                minIf(created_at, event_type = 'WatchEvent' AND repo_name = {repo:String}) AS starred
         FROM github_events
         WHERE created_at < {end:DateTime} AND actor_login IN (
           SELECT actor_login FROM github_events
           WHERE event_type = 'WatchEvent' AND repo_name = {repo:String}
             AND created_at >= {from:DateTime} AND created_at < {end:DateTime} AND ${BOT_FILTER}
           GROUP BY actor_login ORDER BY cityHash64(actor_login) LIMIT ${STAR_SAMPLE}
         )
         GROUP BY actor_login
       )
       WHERE starred >= {from:DateTime}
       GROUP BY month`,
      { repo, end, from }
    ),
    // 1 in 100 accounts. The result is the same for every repository, so it is cached across them.
    query(
      `SELECT toString(star_month) AS month, count() AS stars, countIf(${SINGLE_USE}) AS github_single_use
       FROM (
         SELECT actor_login, count() AS events, uniqExact(toDate(created_at)) AS active_days,
                groupArrayIf(toStartOfMonth(created_at), event_type = 'WatchEvent' AND created_at >= {from:DateTime}) AS star_months
         FROM github_events
         WHERE created_at < {end:DateTime} AND cityHash64(actor_login) % 100 = 7 AND ${BOT_FILTER}
         GROUP BY actor_login
       )
       ARRAY JOIN star_months AS star_month
       GROUP BY month`,
      { end, from }
    ),
    query(
      `SELECT toString(toStartOfMonth(created_at)) AS month, count() AS stars_given
       FROM github_events
       WHERE event_type = 'WatchEvent' AND repo_name = {repo:String}
         AND created_at >= {from:DateTime} AND created_at < {end:DateTime}
       GROUP BY month`,
      { repo, end, from }
    ),
  ]);
  const byMonth = (r) => new Map(r.data.map((row) => [row.month, row]));
  const [ours, everyone, given] = [sample, github, totals].map(byMonth);
  const round = (v) => Number(v.toFixed(4));
  let sampled = 0;
  let single = 0;
  let expected = 0;
  const points = months.map((month) => {
    const row = ours.get(month) || {};
    const all = everyone.get(month) || {};
    const accounts = n(row.sampled);
    const share = accounts >= STAR_FLAG.sampled ? n(row.single_use) / accounts : null;
    const githubShare = n(all.stars) ? n(all.github_single_use) / n(all.stars) : 0;
    sampled += accounts;
    single += n(row.single_use);
    expected += githubShare * accounts;
    return {
      month,
      stars: n(given.get(month)?.stars_given),
      sampled: accounts,
      share: share === null ? null : round(share),
      github_share: round(githubShare),
      unusual: share !== null && share >= STAR_FLAG.share && share >= githubShare * STAR_FLAG.times,
    };
  });
  const enough = sampled >= STAR_FLAG.sampled;
  return {
    repo,
    end,
    sampled,
    share: enough ? round(single / sampled) : null,
    github_share: enough ? round(expected / sampled) : null,
    points,
  };
}

/** Tags such as v2.0.0-rc.1, 5.3.0-dev.20260101 or nightly-2026-01-01. GitHub's own flag is not in the source. */
const PRERELEASE =
  "match(tag, '(?i)(^|[-._])(alpha|beta|rc|canary|next|dev|nightly|preview|pre|insiders?|snapshot|experimental)([-._0-9]|$)')";

/**
 * Releases of the last 24 months: release days per month, and the latest releases with the pull requests merged
 * since the one before. Tags published on one day are one release, because monorepos publish many at once.
 */
export async function repoReleases(repo) {
  const end = await dataEnd();
  const months = monthsBefore(end, 24);
  const params = { repo, end, from: `${months[0]} 00:00:00` };
  const [releases, merges] = await Promise.all([
    query(
      `SELECT toString(toDate(created_at)) AS day, ${PRERELEASE} AS prerelease, uniqExact(tag) AS tag_count,
              arraySlice(arraySort(groupUniqArray(tag)), 1, 3) AS tags
       FROM (SELECT created_at, release_tag_name AS tag FROM github_events
             WHERE event_type = 'ReleaseEvent' AND repo_name = {repo:String}
               AND created_at >= {from:DateTime} AND created_at < {end:DateTime})
       GROUP BY day, prerelease ORDER BY day`,
      params
    ),
    query(
      `SELECT toString(toDate(created_at)) AS day, uniqExact(number) AS merged_that_day
       FROM github_events
       WHERE event_type = 'PullRequestEvent' AND repo_name = {repo:String} AND ${MERGED_PR}
         AND created_at >= {from:DateTime} AND created_at < {end:DateTime}
       GROUP BY day ORDER BY day`,
      params
    ),
  ]);
  const rows = releases.data.map((r) => ({ ...r, prerelease: Boolean(n(r.prerelease)) }));
  const points = months.map((month) => {
    const days = (pre) => rows.filter((r) => r.prerelease === pre && r.day.startsWith(month.slice(0, 7))).length;
    return { month, stable_days: days(false), prerelease_days: days(true) };
  });
  // Projects that only publish pre-releases are shown by those.
  const only_prereleases = rows.length > 0 && rows.every((r) => r.prerelease);
  const listed = only_prereleases ? rows : rows.filter((r) => !r.prerelease);
  return { repo, end, only_prereleases, points, ...releaseIntervals(listed, merges.data) };
}

/** Days and merged pull requests between consecutive releases, newest first. `merges` has one row per day. */
export function releaseIntervals(releases, merges) {
  const all = releases.map((r, i) => {
    const previous = releases[i - 1]?.day;
    const days = previous ? Math.round((Date.parse(r.day) - Date.parse(previous)) / 86400e3) : null;
    // The source has no merges in these weeks, so a count that touches them would be wrong.
    const complete = previous && !(r.day >= MERGE_GAP.from && previous < MERGE_GAP.to);
    return {
      day: r.day,
      tags: r.tags,
      tag_count: n(r.tag_count),
      days_since_previous: days,
      merged_since_previous: complete
        ? merges.filter((m) => m.day > previous && m.day <= r.day).reduce((sum, m) => sum + n(m.merged_that_day), 0)
        : null,
    };
  });
  const gaps = all
    .map((r) => r.days_since_previous)
    .filter((d) => d !== null)
    .sort((a, b) => a - b);
  const middle = gaps.length >> 1;
  const median = gaps.length < 3 ? null : gaps.length % 2 ? gaps[middle] : (gaps[middle - 1] + gaps[middle]) / 2;
  return { median_days_between: median, releases: all.reverse().slice(0, 10) };
}

/** Repositories below this many stars are not ranked: millions are alike, and one star changes the place. */
export const MIN_PEER_STARS = 50;
const PEER_COUNT = 300;
const PEER_METRICS = ["stars", "forks", "contributors", "prs", "issues"];

/**
 * Where a repository ranks among the 300 nearest by stars and age, on the activity of the last 365 days. Twice or
 * half the stars is as far away as two years of age. Peers have between a quarter and four times the stars.
 */
export async function repoPeers(repo) {
  const end = await dataEnd();
  const self = await query(
    `SELECT count() AS own_stars, toString(min(created_at)) AS own_first
     FROM github_events
     WHERE event_type = 'WatchEvent' AND repo_name = {repo:String} AND created_at < {end:DateTime}`,
    { repo, end }
  );
  const total = n(self.data[0]?.own_stars);
  if (total < MIN_PEER_STARS) return { repo, end, stars: total, peers: null, metrics: [] };

  const params = { repo, end, total, first: self.data[0].own_first };
  const nearest = `
    SELECT repo_name, count() AS total_stars, min(created_at) AS first_star
    FROM github_events
    WHERE event_type = 'WatchEvent' AND created_at < {end:DateTime} AND repo_name != {repo:String}
    GROUP BY repo_name
    HAVING total_stars >= {total:UInt32} / 4 AND total_stars <= {total:UInt32} * 4
    ORDER BY abs(log2(total_stars / {total:UInt32})) + abs(dateDiff('day', first_star, {first:DateTime})) / 730, repo_name
    LIMIT ${PEER_COUNT}`;
  const [range, activity] = await Promise.all([
    query(
      `SELECT count() AS peer_count, min(total_stars) AS stars_min, max(total_stars) AS stars_max,
              toYear(min(first_star)) AS year_min, toYear(max(first_star)) AS year_max
       FROM (${nearest})`,
      params
    ),
    query(
      `SELECT repo_name AS repo,
              countIf(event_type = 'WatchEvent') AS stars,
              countIf(event_type = 'ForkEvent') AS forks,
              countIf(event_type = 'PullRequestEvent' AND action = 'opened') AS prs,
              countIf(event_type = 'IssuesEvent' AND action = 'opened') AS issues,
              uniqIf(actor_login, event_type IN ${CONTRIB_EVENTS} AND ${BOT_FILTER}) AS contributors,
              'peers' AS source
       FROM github_events
       WHERE event_type IN ('WatchEvent', 'ForkEvent', 'PushEvent', 'PullRequestEvent', 'IssuesEvent', 'IssueCommentEvent',
                            'PullRequestReviewEvent', 'PullRequestReviewCommentEvent')
         AND created_at >= {end:DateTime} - INTERVAL 365 DAY AND created_at < {end:DateTime}
         AND (repo_name = {repo:String} OR repo_name IN (SELECT repo_name FROM (${nearest})))
       GROUP BY repo`,
      params
    ),
  ]);
  const group = range.data[0];
  const count = n(group.peer_count);
  if (!count) return { repo, end, stars: total, peers: null, metrics: [] };
  const own = activity.data.find((r) => r.repo === repo) || {};
  const others = activity.data.filter((r) => r.repo !== repo);
  return {
    repo,
    end,
    stars: total,
    peers: {
      count,
      stars_min: n(group.stars_min),
      stars_max: n(group.stars_max),
      year_min: n(group.year_min),
      year_max: n(group.year_max),
    },
    metrics: PEER_METRICS.map((id) => ({
      id,
      ...rankAmong(
        n(own[id]),
        others.map((r) => n(r[id])),
        count
      ),
    })),
  };
}

/** Median of the peers and the share of them below `value`; ties count half. Peers without a row had no activity. */
export function rankAmong(value, others, count) {
  const values = [...others, ...Array(Math.max(0, count - others.length)).fill(0)].sort((a, b) => a - b);
  const below = values.filter((v) => v < value).length;
  const equal = values.filter((v) => v === value).length;
  const middle = values.length >> 1;
  return {
    value,
    median: values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2,
    percentile: Math.round(((below + equal / 2) / values.length) * 100),
  };
}

export async function compare(repos, { rollups = config.rollups } = {}) {
  const end = await dataEnd();
  const contributors = `uniqIf(actor_login, event_type IN ${CONTRIB_EVENTS}) AS contributors`;
  const [monthly, totals, people] = await Promise.all([
    query(
      rollups
        ? `SELECT r.repo_name AS repo_name, toString(toStartOfMonth(r.day)) AS month, sum(r.stars) AS stars
           FROM repo_daily AS r
           WHERE r.repo_name IN {repos:Array(String)} AND r.file_time < {end:DateTime}
           GROUP BY repo_name, month HAVING stars > 0 ORDER BY month`
        : `SELECT repo_name, toString(toStartOfMonth(created_at)) AS month, count() AS stars
       FROM github_events
       WHERE event_type = 'WatchEvent' AND repo_name IN {repos:Array(String)} AND created_at < {end:DateTime}
       GROUP BY repo_name, month ORDER BY month`,
      { repos, end }
    ),
    query(
      rollups
        ? `SELECT r.repo_name AS repo_name, sum(r.stars) AS stars, sum(r.forks) AS forks,
                  sum(r.prs_opened) AS prs, sum(r.issues_opened) AS issues,
                  sumIf(r.stars, r.file_time >= {end:DateTime} - INTERVAL 30 DAY) AS stars_30d
           FROM repo_daily AS r
           WHERE r.repo_name IN {repos:Array(String)} AND r.file_time < {end:DateTime}
           GROUP BY repo_name`
        : `SELECT repo_name,
              countIf(event_type = 'WatchEvent') AS stars,
              countIf(event_type = 'ForkEvent') AS forks,
              countIf(event_type = 'PullRequestEvent' AND action = 'opened') AS prs,
              countIf(event_type = 'IssuesEvent' AND action = 'opened') AS issues,
              ${contributors},
              countIf(event_type = 'WatchEvent' AND created_at >= {end:DateTime} - INTERVAL 30 DAY) AS stars_30d
       FROM github_events
       WHERE repo_name IN {repos:Array(String)} AND created_at < {end:DateTime}
       GROUP BY repo_name`,
      { repos, end }
    ),
    rollups
      ? query(
          `SELECT repo_name, ${contributors}
           FROM github_events
           WHERE event_type IN ${CONTRIB_EVENTS} AND repo_name IN {repos:Array(String)} AND created_at < {end:DateTime}
           GROUP BY repo_name`,
          { repos, end }
        )
      : null,
  ]);
  const months = [...new Set(monthly.data.map((r) => r.month))].sort();
  const series = repos.map((repo) => {
    const map = new Map(monthly.data.filter((r) => r.repo_name === repo).map((r) => [r.month, n(r.stars)]));
    let total = 0;
    return { repo, cumulative: months.map((m) => (total += map.get(m) || 0)) };
  });
  const byRepo = new Map(totals.data.map((t) => [t.repo_name, t]));
  for (const p of people?.data ?? []) byRepo.set(p.repo_name, { ...byRepo.get(p.repo_name), ...p });
  return {
    end,
    months,
    series,
    totals: repos.map((repo) => {
      const t = byRepo.get(repo) || {};
      return {
        repo,
        stars: n(t.stars),
        forks: n(t.forks),
        prs: n(t.prs),
        issues: n(t.issues),
        contributors: n(t.contributors),
        stars_30d: n(t.stars_30d),
      };
    }),
  };
}

// ---------------------------------------------------------------- Developer

export async function developer(login) {
  const end = await dataEnd();
  const [mix, repos, heat, monthly] = await Promise.all([
    query(
      `SELECT toString(event_type) AS type, count() AS c, toString(min(created_at)) AS first_seen, toString(max(created_at)) AS last_seen
       FROM github_events WHERE actor_login = {login:String} AND created_at < {end:DateTime}
       GROUP BY type ORDER BY c DESC`,
      { login, end }
    ),
    query(
      `SELECT repo_name AS repo, count() AS events,
              countIf(event_type = 'PullRequestEvent' AND action = 'opened') AS prs,
              countIf(event_type = 'PushEvent') AS pushes
       FROM github_events
       WHERE actor_login = {login:String} AND event_type IN ${CONTRIB_EVENTS} AND created_at < {end:DateTime}
       GROUP BY repo ORDER BY events DESC LIMIT 10`,
      { login, end }
    ),
    query(
      `SELECT toDayOfWeek(created_at) AS dow, toHour(created_at) AS hour, count() AS c
       FROM github_events
       WHERE actor_login = {login:String} AND event_type IN ${CONTRIB_EVENTS}
         AND created_at >= {end:DateTime} - INTERVAL 365 DAY AND created_at < {end:DateTime}
       GROUP BY dow, hour`,
      { login, end }
    ),
    query(
      `SELECT toString(toStartOfMonth(created_at)) AS month, count() AS events
       FROM github_events
       WHERE actor_login = {login:String} AND event_type IN ${CONTRIB_EVENTS}
         AND created_at >= toStartOfMonth({end:DateTime} - INTERVAL 24 MONTH) AND created_at < {end:DateTime}
       GROUP BY month ORDER BY month`,
      { login, end }
    ),
  ]);
  const total = mix.data.reduce((s, r) => s + n(r.c), 0);
  return {
    login,
    end,
    found: total > 0,
    total,
    first_seen: mix.data.reduce((m, r) => (!m || r.first_seen < m ? r.first_seen : m), null),
    last_seen: mix.data.reduce((m, r) => (!m || r.last_seen > m ? r.last_seen : m), null),
    mix: mix.data.map((r) => ({ type: r.type, count: n(r.c) })),
    repos: repos.data.map((r) => ({ repo: r.repo, events: n(r.events), prs: n(r.prs), pushes: n(r.pushes) })),
    heatmap: heat.data.map((c) => [n(c.hour), n(c.dow) - 1, n(c.c)]),
    monthly: monthly.data.map((m) => ({ month: m.month, events: n(m.events) })),
  };
}

// ---------------------------------------------------------------- helpers

/** Every calendar date (YYYY-MM-DD, UTC) touched by the window [end - days, end). */
export function dateRange(end, days) {
  const endMs = Date.parse(end.replace(" ", "T") + "Z");
  const last = new Date(endMs - 1000).toISOString().slice(0, 10);
  const out = [];
  for (let t = endMs - days * 86400000; ; t += 86400000) {
    const d = new Date(t).toISOString().slice(0, 10);
    out.push(d);
    if (d >= last) break;
  }
  return out;
}

// ---------------------------------------------------------------- Coverage

/**
 * Weekly totals for the last two years of data, up to the newest event, with the known source changes.
 * Not bounded by the data end: it shows why the data end is where it is.
 */
export async function coverage(weeks = 104) {
  const [end, r] = await Promise.all([
    dataEnd(),
    query(
      `WITH (SELECT max(created_at) FROM github_events) AS newest_event
       SELECT toString(toStartOfWeek(created_at, 1)) AS week,
              count() AS events,
              countIf(event_type = 'WatchEvent') AS stars,
              countIf(event_type = 'PullRequestEvent' AND action = 'opened') AS prs_opened,
              countIf(event_type = 'PullRequestEvent' AND ${MERGED_PR}) AS prs_merged,
              countIf(event_type = 'PushEvent') AS pushes,
              toString(any(newest_event)) AS newest
       FROM github_events
       WHERE created_at >= toStartOfWeek(newest_event, 1) - INTERVAL {weeks:UInt16} WEEK
         AND created_at < toStartOfWeek(newest_event, 1)
       GROUP BY week
       ORDER BY week`,
      { weeks }
    ),
  ]);
  return {
    end,
    newest: r.data[0]?.newest ?? null,
    weeks: r.data.map((w) => ({
      week: w.week,
      events: n(w.events),
      stars: n(w.stars),
      prs_opened: n(w.prs_opened),
      prs_merged: n(w.prs_merged),
      pushes: n(w.pushes),
    })),
    notes: SOURCE_NOTES,
  };
}
