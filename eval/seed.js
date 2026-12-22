// A small, repeatable stand-in for github_events, computed by ClickHouse from numbers().
// Each event type ranks repositories and people differently, and merges use all three forms found in the real data,
// so a query with the wrong type, window or merge rule gives a different answer.

const REPOS = [
  "facebook/react", "vuejs/core", "openclaw/openclaw", "ollama/ollama", "vercel/next.js", "torvalds/linux",
  "tensorflow/tensorflow", "pytorch/pytorch", "rust-lang/rust", "golang/go", "microsoft/vscode",
  "kubernetes/kubernetes", "home-assistant/core", "ClickHouse/ClickHouse", "sveltejs/svelte", "zed-industries/zed",
  "microsoft/TypeScript", "microsoft/playwright", "microsoft/terminal", "microsoft/markitdown", "microsoft/PowerToys",
  "google/guava", "google/material-design-icons", "google/zx", "google/jax", "google/comprehensive-rust",
  "facebook/docusaurus", "facebook/react-native", "facebook/rocksdb", "facebook/folly",
  "vercel/swr", "vercel/ai", "vercel/turborepo", "vercel/hyper",
]; // prettier-ignore
const OTHERS = Array.from({ length: 60 - REPOS.length }, (_, i) => `octo-${i + 1}/app-${i + 1}`);
const PEOPLE = ["torvalds", "sebmarkbage", "bpasero", "antirez", "gaearon"];
const BOTS = ["dependabot[bot]", "renovate[bot]", "Copilot", "robot-clickhouse", "k8s-ci-bot"];
export const SEED_ROWS = 400_000;

const list = (names) => `[${names.map((n) => `'${n}'`).join(", ")}]`;

/** SELECT producing the events; `end` is the first second after the data. */
export function seedSql(end) {
  return `SELECT
    kind AS event_type,
    toDateTime('${end}') - INTERVAL ago SECOND AS created_at,
    toStartOfHour(created_at) AS file_time,
    created_at AS updated_at,
    ${list([...REPOS, ...OTHERS])}[1 + (toUInt32(60 * pow(u2, 1.8)) + 17 * kindIndex + 7 * toYear(created_at)) % 60] AS repo_name,
    (15 + cityHash64(repo_name) % 385) * pow(u3, 1.8) AS person,
    multiIf(r % 100 < 22, ${list(BOTS)}[1 + r % 5],
            person < 5, ${list(PEOPLE)}[1 + (toUInt32(person) + kindIndex) % 5],
            concat('dev-', toString(toUInt32(person) + cityHash64(repo_name, kindIndex) % 9))) AS actor_login,
    multiIf(kind = 'WatchEvent', 'started', kind = 'ReleaseEvent', 'published',
            kind = 'PullRequestEvent', multiIf(p < 45, 'opened', p < 55, 'merged', 'closed'),
            kind = 'IssuesEvent', multiIf(p < 55, 'opened', p < 90, 'closed', 'reopened'),
            kind IN ('IssueCommentEvent', 'PullRequestReviewEvent', 'PullRequestReviewCommentEvent'), 'created', 'none') AS action,
    toUInt8(kind = 'PullRequestEvent' AND p >= 55 AND p < 75) AS merged,
    if(kind = 'PullRequestEvent' AND p >= 65 AND p < 85, created_at, toDateTime(0)) AS merged_at,
    if(action IN ('closed', 'merged'), created_at, toDateTime(0)) AS closed_at,
    if(merged = 1, 'gaearon', '') AS merged_by,
    toUInt32(1 + number % 5000) AS number,
    concat('Change ', toString(number)) AS title,
    ['bug'] AS labels,
    if(action IN ('closed', 'merged'), 'closed', 'open') AS state,
    toUInt32(r % 7) AS comments,
    'NONE' AS author_association,
    toUInt32(r % 3) AS review_comments, toUInt32(r % 5) AS commits, toUInt32(r % 300) AS additions,
    toUInt32(r % 200) AS deletions, toUInt32(r % 20) AS changed_files, toUInt32(r % 4) AS push_size,
    toUInt32(r % 4) AS push_distinct_size,
    if(kind = 'ReleaseEvent', concat('v', toString(number % 90)), '') AS release_tag_name,
    if(kind = 'PullRequestReviewEvent', 'approved', 'none') AS review_state,
    '' AS ref, 'none' AS ref_type
  FROM (
    SELECT number AS n0, cityHash64(number, 1) AS r, cityHash64(number, 5) % 100 AS p,
      cityHash64(number, 2) % 1000000 / 1000000 AS u2, cityHash64(number, 3) % 1000000 / 1000000 AS u3,
      1 + toUInt32(11 * 365 * 86400 * pow(cityHash64(number, 4) % 1000003 / 1000003, 4)) AS ago,
      1 + cityHash64(number, 6) % 20 AS slot,
      ['WatchEvent', 'WatchEvent', 'WatchEvent', 'WatchEvent', 'WatchEvent', 'ForkEvent', 'ForkEvent', 'PushEvent',
       'PushEvent', 'PullRequestEvent', 'PullRequestEvent', 'PullRequestEvent', 'PullRequestEvent', 'IssuesEvent',
       'IssuesEvent', 'IssueCommentEvent', 'IssueCommentEvent', 'PullRequestReviewEvent', 'ReleaseEvent',
       'CreateEvent'][slot] AS kind,
      indexOf(['WatchEvent', 'ForkEvent', 'PushEvent', 'PullRequestEvent', 'IssuesEvent', 'IssueCommentEvent',
       'PullRequestReviewEvent', 'ReleaseEvent', 'CreateEvent'], kind) AS kindIndex,
      number
    FROM numbers(${SEED_ROWS})
  )`;
}

/** Runs `sql` against the stand-in: the name github_events then means the events above. */
export const onSeed = (sql, end) => `WITH github_events AS (${seedSql(end)})\n${sql}`;
