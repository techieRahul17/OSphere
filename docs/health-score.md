# Health score

The health score is a number from 0 to 100 on every repository page. It answers one question: compared with other active projects, how does this one work on GitHub? This page is the whole formula.

It does not measure code quality, security, documentation or usefulness. A finished library that needs little work can score low.

The project owner reviewed and approved this formula on 23 December 2026. A change to the parts, weights, scales or minimum samples needs a new review.

## Formula

The score is the plain average of five parts, rounded. Every part has the same weight. A part without enough data is left out and shown as "Not counted"; it never counts as 0.

| Part               | What it measures, over the last 365 days                                            |
| ------------------ | ----------------------------------------------------------------------------------- |
| Review speed       | Median hours from opening a pull request to the first review by another person      |
| Merge rate         | Merged pull requests, divided by those merged or closed                             |
| Contributor growth | People who opened a pull request, divided by the same count for the 365 days before |
| Bus factor         | The fewest people who opened half of the merged pull requests                       |
| Release frequency  | Days with at least one release published on GitHub                                  |

Pull request parts cover pull requests opened by people. Automation accounts are excluded, and so are pull requests whose opening is missing from the source.

## Scales

| Part         | Scores 0 at | Scores 100 at | Scale  | Smallest sample |
| ------------ | ----------- | ------------- | ------ | --------------- |
| `review`     | 60          | 1             | log    | 20              |
| `merge_rate` | 0.7         | 0.97          | linear | 20              |
| `growth`     | 0.4         | 1.2           | linear | 10              |
| `bus_factor` | 1           | 5             | log    | 20              |
| `releases`   | 1           | 36            | log    | 1               |

- Linear: `100 * (value - zero) / (full - zero)`
- Log: `100 * log(value / zero) / log(full / zero)`. Going from 1 to 2 maintainers matters more than from 11 to 12.

Results are limited to 0 and 100 and rounded. The samples are reviewed, finished and merged pull requests, authors in the year before, and release days in two years. A repository that released in the year before and not since scores 0 for releases; one that never publishes releases on GitHub has no release part.

## When there is no score

- Fewer than 20 merged pull requests by known people in the year. Some projects only mirror their code to GitHub. `torvalds/linux` reviews patches by email, and its handful of GitHub pull requests would have scored 5 out of 100, which says nothing about Linux.
- Fewer than 3 parts with enough data.

## Where the scales come from

The marks for 0 and 100 are the 10th and 90th percentiles of a reference group, rounded. The group is 900 repositories from a fixed 1 in 12 of all repositories, each with at least 30 merged pull requests in the year and 100 stars. Measured on 23 December 2026 for the year before 2026-03-01:

| Part               | Repositories | 10th  | 25th  | Median | 75th   | 90th   |
| ------------------ | ------------ | ----- | ----- | ------ | ------ | ------ |
| Review speed       | 473          | 1.0 h | 2.8 h | 10.7 h | 21.5 h | 60.4 h |
| Merge rate         | 739          | 71%   | 82%   | 89%    | 94%    | 97%    |
| Contributor growth | 566          | 40%   | 56%   | 75%    | 94%    | 125%   |
| Bus factor         | 700          | 1     | 1     | 2      | 3      | 5      |
| Release frequency  | 679          | 1     | 3     | 7      | 17     | 33     |
| Score              | 667          | 31    | 39    | 50     | 61     | 72     |

Repeat it with `node scripts/measure-health-scales.js`. Measure again whenever `OSPHERE_DATA_END` moves.

Using a reference group also deals with a fault in the source. The feed has dropped events since mid-2025 ([data notes](data-notes.md)), so the typical project appears to have lost a quarter of its contributors. Fixed targets would mark every project down for that. Compared with others measured on the same feed, the typical project scores about 50.

## Known limits

- Events are dropped at random, so parts for small projects move by several points. Do not read meaning into small differences.
- Between 9 October and 1 December 2025 the source recorded no merges. The merge rate skips those weeks, and the bus factor misses their merges.
- From December 2025 the source records fewer pull requests closed without a merge: the merge rate across GitHub rises from about 78% to 91%. All projects are affected alike.
- Work pushed without a pull request, reviews outside GitHub and releases announced elsewhere are not counted.

## Check a score

Every panel links to its query on the SQL page. It returns the inputs in one row; apply the scales above by hand. `GET /api/repo/{owner}/{name}/health` returns the inputs, each part and the same query. The code is `server/health.js` and `HEALTH_INPUTS` in `server/queries.js`.
