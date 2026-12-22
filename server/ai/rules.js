// Built-in rules for the assistant: reads what is counted, when, where and how it is grouped, and writes the query.
// Used when no model is configured or a call fails. Pure functions, no I/O.
// Accuracy is measured by scripts/evaluate.js; see docs/evaluation.md before changing a pattern.
import { isPerson } from "../people.js";

const MERGED = "(action = 'merged' OR (action = 'closed' AND (merged = 1 OR merged_at > toDateTime(86400))))";
const CONTRIBUTIONS =
  "('PushEvent', 'PullRequestEvent', 'IssuesEvent', 'IssueCommentEvent', 'PullRequestReviewEvent', 'PullRequestReviewCommentEvent')";

// First match wins, so the more specific measure comes first ("issue comments" before "issues").
const METRICS = [
  { key: "reviews", match: /review/, where: "event_type = 'PullRequestReviewEvent'", label: "pull request reviews" },
  { key: "comments", match: /comment/, where: "event_type = 'IssueCommentEvent'", label: "issue comments" },
  { key: "prs_merged", match: /merg/, where: `event_type = 'PullRequestEvent' AND ${MERGED}`, label: "merged pull requests" },
  { key: "releases", match: /releas/, where: "event_type = 'ReleaseEvent'", label: "releases" },
  { key: "forks", match: /fork/, where: "event_type = 'ForkEvent'", label: "forks" },
  { key: "stars", match: /\bstar(s|red|gazers?)?\b/, where: "event_type = 'WatchEvent'", label: "new stars" },
  { key: "issues_closed", match: /clos\w* (\w+ ){0,3}issues?\b|issues? (\w+ ){0,3}clos/, where: "event_type = 'IssuesEvent' AND action = 'closed'", label: "closed issues" },
  { key: "issues_opened", match: /issue/, where: "event_type = 'IssuesEvent' AND action = 'opened'", label: "issues opened" },
  { key: "prs_opened", match: /pull request|\bprs?\b/, where: "event_type = 'PullRequestEvent' AND action = 'opened'", label: "pull requests opened" },
  { key: "pushes", match: /\bpush/, where: "event_type = 'PushEvent'", label: "pushes" },
  { key: "contributors", match: /contribut/, where: `event_type IN ${CONTRIBUTIONS} AND ${isPerson()}`, label: "contributors", value: "uniq(actor_login)" },
  { key: "events", match: /\bevents?\b|activity|happen/, where: null, label: "events" },
  { key: "stars", match: /popular|trending|hottest|grow|momentum/, where: "event_type = 'WatchEvent'", label: "new stars" },
]; // prettier-ignore
const metric = (key) => METRICS.find((m) => m.key === key);

// Things people ask about that GitHub events do not record.
const NOT_IN_DATA = [
  [/\b(programming )?languages?\b|\b(python|javascript|typescript|java|rust|golang|ruby|php|kotlin|swift|c\+\+) (repo|project|librar|framework|package)/, "the programming language of a repository"],
  [/\bcountr(y|ies)\b|\blocations?\b|\bcit(y|ies)\b|developers (from|in) [a-z]+/, "the country or location of a person"],
  [/\bcompan(y|ies)\b|\bemployers?\b/, "the company a person works for"],
  [/\bdownloads?\b|\binstalls?\b/, "downloads or installs"],
  [/\blicen[sc]es?\b/, "the license of a repository"],
  [/\btest coverage\b|\bcode quality\b|\blines of code\b/, "code quality or test coverage"],
]; // prettier-ignore

const MONTHS = "january february march april may june july august september october november december".split(" ");
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const NUMBER = `\\d+|${Object.keys(WORDS).join("|")}`;
const toNumber = (s) => WORDS[s] ?? Number(s);

/** Reads "last 7 days", "past two weeks", "previous month" etc. Defaults to 30 days. Capped at 10 years. */
export function windowDays(question) {
  const q = question.toLowerCase();
  const m = q.match(new RegExp(`(?:last|past|previous)\\s+(${NUMBER})?\\s*(day|week|month|year)s?`));
  if (!m) return /\btoday\b|\b24 ?h(ours)?\b/.test(q) ? 1 : 30;
  return Math.min(Math.max(1, toNumber(m[1] ?? 1)) * { day: 1, week: 7, month: 30, year: 365 }[m[2]], 3650);
}

/** The period a question names: { where, text, all }. `all` means that it named none. */
function period(q, end) {
  const before = `created_at < toDateTime('${end}')`;
  const month = q.match(new RegExp(`\\b(${MONTHS.join("|")}) (20\\d\\d)\\b`));
  if (month) {
    const at = MONTHS.indexOf(month[1]);
    const day = (n) => new Date(Date.UTC(Number(month[2]), n, 1)).toISOString().slice(0, 10);
    return {
      where: `created_at >= '${day(at)}' AND created_at < '${day(at + 1)}' AND ${before}`,
      text: `in ${month[1][0].toUpperCase()}${month[1].slice(1)} ${month[2]}`,
    };
  }
  const year = q.match(/\b(?:in|during|for|of) (20\d\d)\b/);
  if (year)
    return {
      where: `created_at >= '${year[1]}-01-01' AND created_at < '${Number(year[1]) + 1}-01-01' AND ${before}`,
      text: `in ${year[1]}`,
    };
  const named = /\b(last|past|previous) \S+|\btoday\b|\b24 ?h(ours)?\b|\bthis (week|month|year)\b|\brecent/.test(q);
  const days = /\bthis week\b/.test(q) ? 7 : windowDays(q);
  return {
    where: `created_at >= toDateTime('${end}') - INTERVAL ${days} DAY AND ${before}`,
    text: days === 1 ? "in the last 24 hours" : `in the last ${days} days`,
    all: named ? null : { where: before, text: "since the first record" },
  };
}

const REPO = /(?<![\w@/.-])([A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9_.-]*[A-Za-z0-9_-])(?![\w/])/g;
/** Every owner/name token in the text, in order. */
export const extractRepos = (question) => [...new Set([...question.matchAll(REPO)].map((m) => m[1]))];
/** First owner/name token in the text, if any. */
export const extractRepo = (question) => extractRepos(question)[0] ?? null;

const extractActor = (question) =>
  question.match(/(?:^|\s)@([A-Za-z0-9][A-Za-z0-9-]{0,38})\b/)?.[1] ??
  question.match(
    /\b(?:user|account|developer) (?!with\b|who\b|that\b|by\b|in\b)([A-Za-z0-9][A-Za-z0-9-]{0,38})\b/i
  )?.[1] ??
  null;
const extractOwner = (question) =>
  question.match(/\b([A-Za-z0-9][A-Za-z0-9-]{0,38}) (?:organi[sz]ation|org)\b/i)?.[1] ??
  question.match(/\bowned by ([A-Za-z0-9][A-Za-z0-9-]{0,38})\b/i)?.[1] ??
  null;

// How to group by time. "Which day", "per day", "each day" and "daily" all mean one row per day.
const GROUPS = [
  { match: /hours? of (the )?day|\bper hour\b|\bby hour\b|\bhourly\b/, column: "hour", sql: "toHour(created_at)", adjective: "by hour of the day", cycle: true },
  { match: /weekdays?|days? of the week/, column: "weekday", sql: "toDayOfWeek(created_at)", adjective: "by weekday", cycle: true, note: " Weekdays run from 1 (Monday) to 7 (Sunday)." },
  { unit: "day", adverb: "daily", column: "day", sql: "toDate(created_at)", adjective: "per day" },
  { unit: "week", adverb: "weekly", column: "week", sql: "toMonday(created_at)", adjective: "per week" },
  { unit: "month", adverb: "monthly", column: "month", sql: "toStartOfMonth(created_at)", adjective: "per month" },
  { unit: "year", adverb: "yearly|annual(?:ly)?", column: "year", sql: "toYear(created_at)", adjective: "per year" },
]; // prettier-ignore
const byTime = (q) =>
  GROUPS.find((g) =>
    g.match
      ? g.match.test(q)
      : new RegExp(`\\b(?:per|by|each|every|which|what|busiest) ${g.unit}\\b|\\b(?:${g.adverb})\\b`).test(q)
  );

const LIMIT = 20;
function limitOf(q) {
  const m =
    q.match(new RegExp(`\\btop (${NUMBER})\\b`)) ??
    q.match(
      new RegExp(
        `\\b(?:the|give me|show me) (${NUMBER}) (?:\\w+ )?(?:most|fastest|busiest|biggest|repo|project|people|developer)`
      )
    );
  return m ? Math.min(Math.max(toNumber(m[1]), 1), 100) : LIMIT;
}

const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const select = (columns, where, tail = "") =>
  `SELECT ${columns}\nFROM github_events\nWHERE ${where.filter(Boolean).join("\n  AND ")}${tail}`;

/**
 * Maps a question to a query.
 * `notice` says what the rules could not do; null when they understood the question.
 * @returns {{ title: string, sql: string, explanation: string, notice: string | null, chart: { type: string, x: string, y: string } }}
 */
export function templateSql(question, end) {
  const q = question.toLowerCase();
  const repos = extractRepos(question);
  const actor = extractActor(question);
  const owner = repos.length ? null : extractOwner(question);
  const words = q
    .replace(REPO, " ")
    .replace(/(^|\s)@\S+/g, " ")
    .replace(/\s+/g, " ");
  const span = period(words, end);
  const any = span.all ?? span;
  const group = byTime(words);
  const people =
    /\bwho\b|\bpeople\b|developer|\breviewers?\b|maintainers?\b|\bpersons?\b|\busers?\b/.test(words) &&
    !/^\s*where\b/.test(words);
  const counts = /\bhow (many|often)\b|\bnumber of\b|\btotal\b|\bcount\b/.test(words);

  let notice = null;
  const missing = NOT_IN_DATA.find(([re]) => re.test(words))?.[1];
  const ratio =
    /\bpercent(age)?\b|\bshare of\b|\bratio\b|\baverage\b|\bmedian\b|\bper (pull request|issue|star|fork|contributor)\b/.test(
      words
    );
  let m = METRICS.find((x) => x.match.test(words));
  if (missing) notice = `GitHub events do not record ${missing}, so this answers a different question.`;
  else if (ratio)
    notice = "The built-in rules cannot work out shares, ratios or averages. This shows the count instead.";
  else if (!m && !repos.length && !people)
    notice = "The built-in rules did not recognize this question about GitHub, so this is not an answer to it.";
  m ??= people ? metric("prs_opened") : metric("stars");

  const scope = [
    repos.length === 1 && `repo_name = '${repos[0]}'`,
    repos.length > 1 && `repo_name IN (${repos.map((r) => `'${r}'`).join(", ")})`,
    owner && `repo_name LIKE '${owner.replace(/_/g, "\\_")}/%'`,
    actor && `actor_login = '${actor}'`,
  ];
  const place =
    (repos.length ? ` in ${repos.join(" and ")}` : owner ? ` in repositories of ${owner}` : "") +
    (actor ? ` by ${actor}` : "");
  // The title already says what is shown; this says what the numbers rest on.
  const counted =
    (m.key === "contributors"
      ? "People who pushed, or who opened or discussed pull requests or issues. Bots are left out, and the count is approximate."
      : "Counted from public GitHub events.") + (repos.length ? " Repository names are case-sensitive." : "");
  const value = `${m.value ?? "count()"} AS ${m.key}`;
  const plan = (title, sql, explanation, type, x) => ({
    title: sentence(title),
    sql,
    explanation: sentence(explanation),
    notice,
    chart: { type, x, y: m.key },
  });

  // Activity by event type
  if (m.key === "events" && !group && (!counts || /\btypes?\b/.test(words)))
    return plan(
      `GitHub activity by event type${place} ${span.text}`,
      select(
        `toString(event_type) AS event, ${value}`,
        [...scope, span.where],
        "\nGROUP BY event\nORDER BY events DESC"
      ),
      `All public events${place} ${span.text}, grouped by type.`,
      "bar",
      "event"
    );

  // Several repositories side by side
  if (repos.length > 1)
    return plan(
      `${m.label} of ${repos.join(" and ")} ${any.text}`,
      select(`repo_name AS repo, ${value}`, [m.where, ...scope, any.where], `\nGROUP BY repo\nORDER BY ${m.key} DESC`),
      counted,
      "bar",
      "repo"
    );

  // Over time, or the period with the most
  const history = repos.length === 1 && !counts && !people && /history|over time|trend|grow|grew/.test(words);
  const bucket =
    group ??
    (history || /over time|trend/.test(words) ? GROUPS.find((g) => g.unit === (repos.length ? "month" : "day")) : null);
  if (bucket) {
    const when = repos.length || actor ? any : span;
    const most = /\b(which|what)\b.*\b(most|busiest|highest)\b/.test(words);
    const full = most && !bucket.cycle;
    const name =
      m.key === "stars" && bucket.unit === "month" && repos.length && when === span.all
        ? `Star history of ${repos[0]}`
        : bucket.unit === "day"
          ? `Daily ${m.label.replace("new ", "")}${place || " across GitHub"} ${when.text}`
          : `${m.label}${place} ${bucket.adjective} ${when.text}`;
    return plan(
      full ? `${bucket.column} with the most ${m.label}${place} ${when.text}` : name,
      select(
        `${bucket.sql} AS ${bucket.column}, ${value}`,
        [m.where, ...scope, when.where],
        `\nGROUP BY ${bucket.column}\nORDER BY ${full ? `${m.key} DESC\nLIMIT 10` : bucket.column}`
      ),
      counted + (bucket.note ?? ""),
      bucket.cycle || full ? "bar" : "line",
      bucket.column
    );
  }

  // Who
  const contributorsOf = m.key === "contributors" && repos.length === 1 && !counts;
  if (contributorsOf || (people && !counts && !actor && m.key !== "contributors")) {
    const own = contributorsOf ? metric("prs_opened") : m;
    const when =
      contributorsOf && span.all ? { where: period("last 365 days", end).where, text: "in the last 365 days" } : span;
    const title = contributorsOf
      ? `Top contributors to ${repos[0]}`
      : `${own.key === "prs_opened" && !repos.length ? "Most active developers" : `People with the most ${own.label}`}${place} ${when.text}`;
    return {
      ...plan(
        title,
        select(
          `actor_login AS developer, count() AS ${own.key}`,
          [own.where, ...scope, isPerson(), when.where],
          `\nGROUP BY developer\nORDER BY ${own.key} DESC\nLIMIT ${limitOf(words)}`
        ),
        `People ranked by ${own.label}${place} ${when.text}, bots excluded.`,
        "bar",
        "developer"
      ),
      chart: { type: "bar", x: "developer", y: own.key },
    };
  }

  // One number
  const ranks = /\b(which|top|most|where|ranked)\b/.test(words);
  if (counts && !(ranks && !repos.length && !actor && !/^\s*how (many|often)\b/.test(words))) {
    const when = repos.length || actor ? any : span;
    return plan(
      `${m.label}${place || " across GitHub"} ${when.text}`,
      select(value, [m.where, ...scope, when.where]),
      counted,
      "number",
      ""
    );
  }

  // One repository and nothing else to go on: its history of the measure
  if (repos.length === 1)
    return plan(
      m.key === "stars" ? `Star history of ${repos[0]}` : `${m.label}${place} per month ${any.text}`,
      select(
        `toStartOfMonth(created_at) AS month, ${value}`,
        [m.where, ...scope, any.where],
        "\nGROUP BY month\nORDER BY month"
      ),
      counted,
      "line",
      "month"
    );

  // Which repositories
  const best = { stars: "Most starred repositories", forks: "Most forked repositories" };
  return plan(
    `${best[m.key] ?? `Repositories with the most ${m.label}`}${place} ${span.text}`,
    select(
      `repo_name AS repo, ${value}`,
      [m.where, ...scope, span.where],
      `\nGROUP BY repo\nORDER BY ${m.key} DESC\nLIMIT ${limitOf(words)}`
    ),
    `Repositories ranked by ${m.label}${place} ${span.text}.`,
    "bar",
    "repo"
  );
}
