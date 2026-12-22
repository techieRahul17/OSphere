# Data notes

What the source data can and cannot tell you. OSphere reads [GH Archive](https://www.gharchive.org), which records GitHub's public events API. The shape of those events has changed over the years; this page lists the changes that affect OSphere's numbers, with the evidence and what the code does about each.

Every figure below was measured on the public ClickHouse playground (`github_events`). Re-run the queries to check them.

The app's Data page (`#/data`, backed by `GET /api/coverage`) charts weekly volumes for the last two years with these changes marked. Its list of changes comes from `SOURCE_NOTES` in `server/queries.js`; keep it in step with this page.

## Pull request merges

GitHub changed how a merge appears in the event stream in 2025.

| Period                   | How a merge is recorded                                        | Merges per month (approx.) |
| ------------------------ | -------------------------------------------------------------- | -------------------------- |
| Until 2023               | `action = 'closed'` with `merged = 1` and `merged_at` set      | Up to 3.4 million          |
| 2024 to 2025-10-08       | `action = 'closed'` with `merged_at` set; `merged` is always 0 | About 2.9 million          |
| 2025-10-09 to 2025-12-01 | Not recorded at all                                            | 0                          |
| From 2025-12-02          | A separate event with `action = 'merged'`                      | About 2.2 million          |

OSphere counts a merged pull request with `MERGED_PR` in `server/queries.js`:

```sql
event_type = 'PullRequestEvent'
AND (action = 'merged' OR (action = 'closed' AND (merged = 1 OR merged_at > toDateTime(86400))))
```

The generated SQL from the assistant uses the same condition. Monthly pull request charts that cover October to December 2025 carry a caption explaining the gap. Merge rates over windows that include the gap are understated.

Before version 0.1.1, OSphere checked only the `closed` form, so every merged count after 2025-10-08 read zero.

Check:

```sql
SELECT toStartOfMonth(created_at) AS m,
       countIf(action = 'merged') AS merged_action,
       countIf(action = 'closed' AND merged_at > toDateTime(86400)) AS closed_with_merged_at
FROM github_events
WHERE event_type = 'PullRequestEvent' AND created_at >= '2025-06-01' AND created_at < '2026-03-01'
GROUP BY m ORDER BY m
```

## Trimmed payloads from October 2025

From 2025-10-09, pull request and push events carry only identifiers. These columns are empty (empty string, 0 or an empty array) for events after that date:

| Event              | Empty columns                                                                                                                             |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `PullRequestEvent` | `title`, `labels`, `state`, `comments`, `review_comments`, `commits`, `additions`, `deletions`, `changed_files`, `merged_at`, `merged_by` |
| `PushEvent`        | `push_size`, `push_distinct_size`                                                                                                         |

Issue events, issue comments, reviews, releases and stars still carry their full payloads. OSphere does not show pull request titles or push sizes, so no page is affected; questions to the assistant that rely on these columns will return zero for recent periods. Restoring them needs the GitHub API, planned as metadata enrichment in version 0.2.

## Missing pull request events from mid-2025

The feed has dropped single events since about June 2025, so the opening, reviews and merge of one pull request are not always all there. Share of merged pull requests whose opening is also in the source:

| Repository              | March 2025 | June 2025 | September 2025 | February 2026 |
| ----------------------- | ---------- | --------- | -------------- | ------------- |
| `kubernetes/kubernetes` | 90%        | 60%       | 58%            | 24%           |
| `microsoft/vscode`      | 90%        | 59%       | 49%            | 26%           |
| `rust-lang/rust`        | 90%        | 60%       | 55%            | 28%           |

Lifecycle figures match events by pull request number. They count only pull requests with both ends recorded, state that sample next to the figure, and give no median below 5. Losing events evenly does not move a median of merge times much. It does lengthen the time to first review, because a later review is measured when the first is missing.

## Event volume from March 2026

GitHub's public event feed, and so GH Archive, carries far less from March 2026. The ClickHouse playground matches GH Archive exactly for the hours checked, so the loss is upstream and an owned copy of GH Archive does not recover it.

| Period            | GH Archive file per hour | Events per hour | Stars per hour | Pull request events per hour |
| ----------------- | ------------------------ | --------------- | -------------- | ---------------------------- |
| February 2026     | 37 to 45 MB              | about 118,000   | about 3,250    | about 11,300                 |
| April 2026        | about 26 MB              | about 158,000   | about 960      | about 2,700                  |
| From October 2026 | 3 to 5 MB                | 4,000 to 9,500  | about 260      | about 1,500                  |

From March 2026 the feed is dominated by pushes and samples stars, forks and pull requests much more thinly; from October 2026 every type is thin. Counts after February 2026 are therefore not comparable with earlier ones, which is why every window ends at `OSPHERE_DATA_END`, 2026-03-01 by default ([ADR 0003](adr/0003-fixed-data-end.md)). Measured on the hours 2026-02-10 15:00, 2026-04-15 15:00 and 2026-11-15 15:00 UTC.

Restoring complete counts for recent periods needs a different source, such as the GitHub API for the repositories OSphere tracks. This is now part of the enrichment phase of version 0.2.

## Automation accounts

Bots open a large share of pull requests (`dependabot` alone about 100,000 a week). Rankings of people and lifecycle figures exclude accounts ending in `[bot]` or `-bot`, and `Copilot`, which has no such suffix but gave about 59,000 reviews in the last nine days of February 2026. Totals such as "pull requests opened" include them, as GitHub does.

## Single-use accounts and stars

The star authenticity check looks up accounts that starred a repository and counts those whose whole public history is one day with one or two events. Every new account looks like that until it does something else, and dropped events add more, so the share rises across GitHub: 1.5% of stars in March 2025, 3.9% in February 2026. The check therefore always compares with a 1 in 100 sample of all accounts for the same month.

A month is marked when at least 30 accounts were sampled, 25% or more are single-use, and that is at least 4 times the GitHub share. Of 1,515 repository months with 15 or more stars in that sample, 1 in 20 reached 20% and 1 in 100 reached 43%.

| Repository month                       | Accounts      | Single-use  |
| -------------------------------------- | ------------- | ----------- |
| `facebook/react`, March 2025           | 804           | 2%          |
| `facebook/react`, February 2026        | 184           | 6%          |
| Two repositories in their burst months | 983 and 2,954 | 84% and 55% |

A high share does not prove that stars were bought. Lists for beginners and products that ask their users for a star also bring in people who never use GitHub again. The page says so, and never calls a star fake.

## Renamed repositories

GH Archive records the name a repository had at the time. After a rename or a move to another owner, earlier events stay under the old name, so the history under the new name starts at the rename: `vuejs/core` begins in January 2022 (it was `vuejs/vue-next`) and `microsoft/vscode` in May 2019 (it was `Microsoft/vscode`). Totals miss the earlier part. The comparison by age and the ranking among similar repositories take the first star under the current name as the start, and the pages say so.
