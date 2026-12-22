// Measures the scales of the health score on a reference group and prints percentiles for each part.
//   node scripts/measure-health-scales.js
// Reference group: a fixed 1 in 12 of all repositories, those with at least 30 merged pull requests in the last
// 365 days and 100 stars, up to 900 of them. Run it when OSPHERE_DATA_END moves; docs/health-score.md has the results.
import { query } from "../server/clickhouse.js";
import { dataEnd, healthParams, HEALTH_INPUTS, MERGED_PR } from "../server/queries.js";
import { healthScore, HEALTH_PARTS } from "../server/health.js";

const SIZE = 900;
const BATCH = 75;
const chunks = (list, size) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

const end = await dataEnd();
const active = await query(
  `SELECT repo_name AS repo FROM github_events
   WHERE event_type = 'PullRequestEvent' AND created_at >= {end:DateTime} - INTERVAL 365 DAY AND created_at < {end:DateTime}
     AND cityHash64(repo_name) % 12 = 0
   GROUP BY repo HAVING uniqIf(number, ${MERGED_PR}) >= 30
   ORDER BY cityHash64(repo, 'order') LIMIT 9000`,
  { end }
);
const starred = [];
for (const repos of chunks(
  active.data.map((r) => r.repo),
  300
)) {
  const r = await query(
    `SELECT repo_name AS repo FROM github_events
     WHERE event_type = 'WatchEvent' AND repo_name IN {repos:Array(String)} AND created_at < {end:DateTime}
     GROUP BY repo HAVING count() >= 100 ORDER BY cityHash64(repo, 'order')`,
    { repos, end }
  );
  starred.push(...r.data.map((row) => row.repo));
  if (starred.length >= SIZE) break;
}
const results = [];
const batches = chunks(starred.slice(0, SIZE), BATCH);
for (const pair of chunks(batches, 3)) {
  const rows = await Promise.all(pair.map((repos) => query(HEALTH_INPUTS, healthParams(repos, end))));
  for (const r of rows)
    for (const row of r.data)
      results.push(
        healthScore(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, k === "repo" ? v : Number(v) || 0])))
      );
}

function percentiles(name, values) {
  const sorted = values.filter((v) => v !== null).sort((a, b) => a - b);
  const at = (q) => sorted[Math.floor(q * (sorted.length - 1))];
  console.log(
    name.padEnd(12),
    String(sorted.length).padStart(5),
    ...[0.1, 0.25, 0.5, 0.75, 0.9].map((q) => String(at(q)).padStart(8))
  );
}
console.log(`${results.length} repositories, 365 days before ${end}`);
console.log("part".padEnd(12), "count", ...["p10", "p25", "p50", "p75", "p90"].map((h) => h.padStart(8)));
HEALTH_PARTS.forEach(({ id }, i) =>
  percentiles(
    id,
    results.map((r) => r.parts[i].value)
  )
);
percentiles(
  "score",
  results.map((r) => r.score)
);
