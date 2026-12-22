// What the words in a question mean, as SQL. Both question sets build their reference queries from these.
// They are written out here, not imported from server/, so a mistake there cannot hide itself.

const PERSON =
  "actor_login NOT LIKE '%[bot]' AND actor_login NOT ILIKE '%-bot' AND actor_login NOT IN ('robot-clickhouse', 'dependabot', 'renovate', 'Copilot')";
const MERGED = "(action = 'merged' OR (action = 'closed' AND (merged = 1 OR merged_at > toDateTime(86400))))";
const CONTRIBUTION =
  "event_type IN ('PushEvent', 'PullRequestEvent', 'IssuesEvent', 'IssueCommentEvent', 'PullRequestReviewEvent', 'PullRequestReviewCommentEvent')";
const IS = {
  stars: "event_type = 'WatchEvent'",
  forks: "event_type = 'ForkEvent'",
  prs: "event_type = 'PullRequestEvent' AND action = 'opened'",
  merged: `event_type = 'PullRequestEvent' AND ${MERGED}`,
  issues: "event_type = 'IssuesEvent' AND action = 'opened'",
  closedIssues: "event_type = 'IssuesEvent' AND action = 'closed'",
  comments: "event_type = 'IssueCommentEvent'",
  reviews: "event_type = 'PullRequestReviewEvent'",
  releases: "event_type = 'ReleaseEvent'",
  pushes: "event_type = 'PushEvent'",
};

/** Query builders for windows that finish at `end`. */
export function definitions(end) {
  const E = `toDateTime('${end}')`;
  const all = `created_at < ${E}`;
  const last = (days) => `created_at >= ${E} - INTERVAL ${days} DAY AND created_at < ${E}`;
  const between = (from, to) => `created_at >= '${from}' AND created_at < '${to}' AND created_at < ${E}`;
  const y2024 = between("2024-01-01", "2025-01-01");
  const y2025 = between("2025-01-01", "2026-01-01");
  const feb26 = between("2026-02-01", "2026-03-01");
  const jan26 = between("2026-01-01", "2026-02-01");
  const inRepo = (repo) => `repo_name = '${repo}'`;
  const from = (where) => `FROM github_events WHERE ${where}`;
  const count = (...where) => `SELECT count() AS value ${from(where.join(" AND "))}`;
  const topRepos = (...where) =>
    `SELECT repo_name AS label, count() AS value ${from(where.join(" AND "))} GROUP BY label ORDER BY value DESC LIMIT 200`;
  const topPeople = (...where) =>
    `SELECT actor_login AS label, count() AS value ${from([...where, PERSON].join(" AND "))} GROUP BY label ORDER BY value DESC LIMIT 200`;
  const by = (bucket, ...where) =>
    `SELECT ${bucket} AS label, count() AS value ${from(where.join(" AND "))} GROUP BY label`;
  const month = "toStartOfMonth(created_at)";
  const day = "toDate(created_at)";
  const type = "toString(event_type)";
  const crowd = (window) =>
    `SELECT repo_name AS label, uniqExact(actor_login) AS value ${from(`${CONTRIBUTION} AND ${window} AND ${PERSON}`)} GROUP BY label ORDER BY value DESC LIMIT 200`;
  const people = (...where) =>
    `SELECT uniqExact(actor_login) AS value ${from([CONTRIBUTION, ...where, PERSON].join(" AND "))}`;
  const among = (repos, ...where) =>
    `SELECT repo_name AS label, count() AS value ${from([`repo_name IN (${repos.map((r) => `'${r}'`)})`, ...where].join(" AND "))} GROUP BY label`;
  const owned = (owner) => `repo_name LIKE '${owner}/%'`;
  const actor = (login) => `actor_login = '${login}'`;
  return {
    IS,
    E,
    all,
    last,
    between,
    y2024,
    y2025,
    jan26,
    feb26,
    inRepo,
    from,
    count,
    topRepos,
    topPeople,
    by,
    month,
    day,
    type,
    crowd,
    people,
    among,
    owned,
    actor,
  };
}

/** Collects questions as { id, group, kind, question, sql, ... }. */
export function collector(prefix = "") {
  const list = [];
  const add = (group, kind, items) => {
    for (const [question, sql, extra = {}] of items)
      list.push({
        id: `${prefix}${group}-${list.filter((q) => q.group === group).length + 1}`,
        group,
        kind,
        question,
        sql,
        ...extra,
      });
  };
  return { list, add };
}
