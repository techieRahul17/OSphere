# Roadmap

OSphere is built in versions, and each version is built in three phases. How versions, phases and tags relate is explained in [release-process.md](release-process.md). The complete list of features per version, with priorities and status, is generated from `web/js/features.js` into [FEATURE_MAP.md](../FEATURE_MAP.md); the in-app Roadmap page shows the same data.

This page explains the order: why each version comes when it does.

## Principles

1. **Trust before features.** A number users cannot trust is worse than no number. Data coverage (0.2) and metric definitions (0.3) come before discovery features.
2. **Measure the assistant before extending it.** The evaluation suite (0.4, phase 1) lands before follow-up questions or reports.
3. **Every phase is shippable.** A phase ends with a pre-release tag that someone can run.
4. **The API is a product.** From 0.1 the contract is tested; from 0.7 it is frozen as v1.

## Versions

| Version | Name                    | Status                | Why now                                                                                                                                                          |
| ------- | ----------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.1     | Foundation              | Released (v0.1.0)     | Proves the product on public data and puts the engineering base in place: parameterized queries, guardrails, contract, tests, CI/CD.                             |
| 0.2     | Data platform           | Waiting for a cluster | GitHub's public event feed has thinned since March 2026 (requirement P1). OSphere needs its own copy, coverage monitoring and a second source for recent counts. |
| 0.3     | Repository intelligence | In progress           | Adopters and maintainers ask "is this project healthy?". Lifecycle, bus factor and a transparent health score answer it, and need the reliable data from 0.2.    |
| 0.4     | Assistant               | Planned               | Natural-language answers are popular and risky. An accuracy evaluation suite comes first; only then conversation and reports.                                    |
| 0.5     | Discovery and community | Planned               | Breakout detection and collections depend on the trustworthy metrics of 0.3.                                                                                     |
| 0.6     | Accounts and teams      | Planned               | Watchlists and alerts turn a reference site into a daily tool; they need stable metrics to alert on.                                                             |
| 0.7     | Platform and API        | Planned               | Keys, quotas, export, widgets and an MCP server; the API is frozen as v1.                                                                                        |
| 1.0     | General availability    | Planned               | Service level objectives, accessibility audit, light theme, small screens, security review.                                                                      |

## Working on two versions

Version 0.2 is built up to phase 2 (`v0.2.0-beta.1`). What remains needs a production cluster: seven days of hourly loads, response times, and the full backfill. Version 0.3 started on 23 December 2026 rather than wait, because its metrics run on the public dataset. Builds of 0.3 contain everything in 0.2 so far. If the cluster is ready first, 0.2 is released from a `release/v0.2` branch cut at `v0.2.0-beta.1`; otherwise its remaining work ships with 0.3.

## Phase plans for the versions in progress

### 0.2 Data platform

| Phase                 | Tag              | Work                                                                                                              | Done when                                                           |
| --------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 1 Cluster and ingest  | `v0.2.0-alpha.N` | Provision ClickHouse from `clickhouse/schema.sql`; hourly GH Archive loader with gap detection and replay.        | Seven days of hourly loads with no unexplained gap.                 |
| 2 Rollups and cutover | `v0.2.0-beta.N`  | Materialized daily rollups; trending, compare and star history read from rollups; coverage monitor with alerts.   | Rollup endpoints p95 under 800 ms; coverage alert fires in a drill. |
| 3 Enrichment          | `v0.2.0-rc.N`    | GitHub metadata and totals for tracked repositories; full backfill; data end advances only over complete periods. | Exit criteria in FEATURE_MAP.md met for 30 days.                    |

### 0.3 Repository intelligence

| Phase               | Tag              | Work                                                            | Done when                                                                               |
| ------------------- | ---------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1 Lifecycle metrics | `v0.3.0-alpha.N` | Time to first review, time to merge, bus factor.                | Each figure states its sample; known timelines give exact results on a real ClickHouse. |
| 2 Scoring and trust | `v0.3.0-beta.N`  | Health score with a published formula; star authenticity check. | Formula documented and reviewed; every input shown.                                     |
| 3 Context           | `v0.3.0-rc.N`    | Release cadence, aligned timelines, ecosystem percentiles.      | Exit criteria in FEATURE_MAP.md met.                                                    |

## Changing the plan

Plans change. To move, add or drop a feature:

1. Edit `web/js/features.js` (release, priority, description) and, if needed, the version's phases or exit criteria.
2. Run `npm run docs` to regenerate FEATURE_MAP.md. CI fails if you forget.
3. Explain the reason in the pull request. If it changes a version's scope, also record it in an ADR under `docs/adr/`.
