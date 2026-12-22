// Deterministic, rule-based fallbacks for the assistant. Used when no model is configured or a call fails,
// so every assistant feature keeps working offline. Pure functions: no I/O.

/** Reads "last 7 days", "past 2 weeks", "previous month" etc. Defaults to 30 days. Capped at 10 years. */
export function windowDays(question) {
  const m = question.match(/(?:last|past|previous)\s+(\d+)?\s*(day|week|month|year)s?/i);
  if (!m) return /\btoday\b|\b24 ?h(ours)?\b/i.test(question) ? 1 : 30;
  const k = Math.max(1, Number(m[1] || 1));
  return Math.min(k * { day: 1, week: 7, month: 30, year: 365 }[m[2].toLowerCase()], 3650);
}

/** First owner/name token in the text, if any. */
export function extractRepo(question) {
  return question.match(/\b([A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9_.-]+)\b/)?.[1] ?? null;
}

/**
 * Maps a question to a known-good query.
 * @returns {{ title: string, sql: string, explanation: string, chart: { type: string, x: string, y: string } }}
 */
export function templateSql(question, end) {
  const q = question.toLowerCase();
  const repo = extractRepo(question);
  const days = windowDays(q);
  const win = `created_at >= toDateTime('${end}') - INTERVAL ${days} DAY AND created_at < toDateTime('${end}')`;
  const span = days === 1 ? "the last 24 hours" : `the last ${days} days`;

  if (repo && /contributor|who|people|maintainer/.test(q)) {
    return {
      title: `Top contributors to ${repo}`,
      sql: `SELECT actor_login AS developer,
       countIf(event_type = 'PullRequestEvent' AND action = 'opened') AS prs_opened,
       countIf(event_type = 'PushEvent') AS pushes,
       countIf(event_type IN ('PullRequestReviewEvent', 'PullRequestReviewCommentEvent')) AS reviews
FROM github_events
WHERE repo_name = '${repo}' AND actor_login NOT LIKE '%[bot]' AND actor_login != 'Copilot'
  AND created_at >= toDateTime('${end}') - INTERVAL 365 DAY AND created_at < toDateTime('${end}')
GROUP BY developer
ORDER BY prs_opened DESC
LIMIT 20`,
      explanation: `People ranked by pull requests opened in ${repo} over the last year, bots excluded.`,
      chart: { type: "bar", x: "developer", y: "prs_opened" },
    };
  }
  if (repo) {
    return {
      title: `Star history of ${repo}`,
      sql: `SELECT toStartOfMonth(created_at) AS month, count() AS new_stars
FROM github_events
WHERE event_type = 'WatchEvent' AND repo_name = '${repo}' AND created_at < toDateTime('${end}')
GROUP BY month
ORDER BY month`,
      explanation: `New stars per month for ${repo}. Repository names are case-sensitive.`,
      chart: { type: "line", x: "month", y: "new_stars" },
    };
  }
  if (/fork/.test(q))
    return rank(
      "ForkEvent",
      "forks",
      `Most forked repositories in ${span}`,
      win,
      `Repositories ranked by new forks in ${span}.`
    );
  if (/pull request|\bprs?\b|merge/.test(q)) {
    return {
      title: `Repositories with the most pull requests in ${span}`,
      sql: `SELECT repo_name AS repo, count() AS prs_opened
FROM github_events
WHERE event_type = 'PullRequestEvent' AND action = 'opened' AND ${win}
GROUP BY repo
ORDER BY prs_opened DESC
LIMIT 20`,
      explanation: `Repositories ranked by pull requests opened in ${span}.`,
      chart: { type: "bar", x: "repo", y: "prs_opened" },
    };
  }
  if (/issue/.test(q)) {
    return {
      title: `Repositories with the most new issues in ${span}`,
      sql: `SELECT repo_name AS repo, count() AS issues_opened
FROM github_events
WHERE event_type = 'IssuesEvent' AND action = 'opened' AND ${win}
GROUP BY repo
ORDER BY issues_opened DESC
LIMIT 20`,
      explanation: `Repositories ranked by issues opened in ${span}.`,
      chart: { type: "bar", x: "repo", y: "issues_opened" },
    };
  }
  if (/developer|contributor|people|user|who/.test(q)) {
    return {
      title: `Most active developers in ${span}`,
      sql: `SELECT actor_login AS developer, count() AS prs_opened, uniq(repo_name) AS repos
FROM github_events
WHERE event_type = 'PullRequestEvent' AND action = 'opened' AND actor_login NOT LIKE '%[bot]' AND actor_login != 'Copilot' AND ${win}
GROUP BY developer
ORDER BY prs_opened DESC
LIMIT 20`,
      explanation: `Developers ranked by pull requests opened in ${span}, bots excluded.`,
      chart: { type: "bar", x: "developer", y: "prs_opened" },
    };
  }
  if (/event|activity|breakdown|mix|happen/.test(q)) {
    return {
      title: `GitHub activity by event type in ${span}`,
      sql: `SELECT toString(event_type) AS event, count() AS events
FROM github_events
WHERE ${win}
GROUP BY event
ORDER BY events DESC`,
      explanation: `All public GitHub events in ${span}, grouped by type.`,
      chart: { type: "bar", x: "event", y: "events" },
    };
  }
  if (/per day|daily|over time|trend/.test(q)) {
    return {
      title: `Daily stars across GitHub in ${span}`,
      sql: `SELECT toDate(created_at) AS day, count() AS stars
FROM github_events
WHERE event_type = 'WatchEvent' AND ${win}
GROUP BY day
ORDER BY day`,
      explanation: `Stars given on GitHub per day in ${span}.`,
      chart: { type: "line", x: "day", y: "stars" },
    };
  }
  return rank(
    "WatchEvent",
    "stars",
    `Most starred repositories in ${span}`,
    win,
    `Repositories ranked by new stars in ${span}.`
  );
}

function rank(type, metric, title, win, explanation) {
  return {
    title,
    sql: `SELECT repo_name AS repo, count() AS ${metric}
FROM github_events
WHERE event_type = '${type}' AND ${win}
GROUP BY repo
ORDER BY ${metric} DESC
LIMIT 20`,
    explanation,
    chart: { type: "bar", x: "repo", y: metric },
  };
}

/** Month-over-month change in percent, or null when there is no baseline. */
export function growthPct(current, previous) {
  return previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
}

/** Plain-language summary of a repository's metrics, with the same four sections the model is asked for. */
export function templateBrief(m) {
  const fmt = (v) => Number(v || 0).toLocaleString("en-US");
  const trend = growthPct(m.stars_30d, m.stars_prev_30d);
  const mergeRate = m.prs_opened > 0 ? Math.round((m.prs_merged / m.prs_opened) * 100) : null;
  const closeRate = m.issues_opened > 0 ? Math.round((m.issues_closed / m.issues_opened) * 100) : null;
  const watch = [];
  if (trend !== null && trend < -25) watch.push(`star growth fell ${Math.abs(trend)}% month over month`);
  if (closeRate !== null && closeRate < 60) watch.push(`only ${closeRate}% of opened issues have been closed`);
  if (mergeRate !== null && mergeRate < 40) watch.push(`a low pull request merge rate (${mergeRate}%)`);
  if ((m.contributors_30d ?? 0) < 5) watch.push("fewer than five people contributed in the last 30 days");

  const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  return [
    `**Momentum.** ${fmt(m.stars)} stars in total, ${fmt(m.stars_30d)} in the last 30 days` +
      (trend === null ? "." : ` (${trend >= 0 ? "+" : ""}${trend}% against the previous 30 days).`),
    `**Community.** ${fmt(m.contributors)} people have contributed through pushes, pull requests, issues or reviews; ${fmt(m.contributors_30d)} of them in the last 30 days. ${fmt(m.forks)} forks.`,
    `**Delivery.** ${fmt(m.prs_opened)} pull requests opened and ${fmt(m.prs_merged)} merged` +
      (mergeRate === null ? "" : ` (${mergeRate}%)`) +
      `; ${fmt(m.issues_opened)} issues opened and ${fmt(m.issues_closed)} closed; ${fmt(m.releases)} releases.`,
    `**Watch.** ${watch.length ? sentence(watch.join("; ")) + "." : "Nothing in these numbers needs attention."}`,
  ].join("\n\n");
}
