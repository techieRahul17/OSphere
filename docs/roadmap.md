# Roadmap

OSphere is built in versions, and each version is built in three phases. How versions, phases and tags relate is explained in [release-process.md](release-process.md). The complete list of features per version, with priorities and status, is generated from `web/js/features.js` into [FEATURE_MAP.md](../FEATURE_MAP.md); the in-app Roadmap page shows the same data.

This page explains the order: why each version comes when it does.

## Principles

1. **Trust before features.** A number users cannot trust is worse than no number. Metric definitions (0.3) and data coverage (0.5, phase 1) come before discovery features.
2. **Measure the assistant before extending it.** The evaluation suite (0.4, phase 1) lands before follow-up questions or reports.
3. **Every phase is shippable.** A phase ends with a pre-release tag that someone can run.
4. **The API is a product.** From 0.1 the contract is tested; from 0.7 it is frozen as v1.

## Versions

| Version | Name                    | Status            | Why now                                                                                                                                                                                      |
| ------- | ----------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.1     | Foundation              | Released (v0.1.0) | Proves the product on public data and puts the engineering base in place: parameterized queries, guardrails, contract, tests, CI/CD.                                                         |
| 0.3     | Repository intelligence | Released (v0.3.0) | Adopters and maintainers ask "is this project healthy?". Lifecycle, bus factor and a transparent health score answer it.                                                                     |
| 0.4     | Assistant               | In progress       | Natural-language answers are popular and risky. An accuracy evaluation suite comes first; only then conversation and reports.                                                                |
| 0.5     | Discovery and community | Planned           | Breakout detection needs complete, recent data. GitHub's public event feed has thinned since March 2026 (requirement P1), so this version also brings OSphere's own cluster into production. |
| 0.6     | Accounts and teams      | Planned           | Watchlists and alerts turn a reference site into a daily tool; they need stable metrics to alert on.                                                                                         |
| 0.7     | Platform and API        | Planned           | Keys, quotas, export, widgets and an MCP server; the API is frozen as v1.                                                                                                                    |
| 1.0     | General availability    | Planned           | Service level objectives, accessibility audit, light theme, small screens, security review.                                                                                                  |

## What happened to version 0.2

Version 0.2, "Data platform", was built up to `v0.2.0-beta.1` and has no final release. Its code ships in 0.3.0: the hourly loader, the daily rollups, the coverage monitor and the GitHub facts. CI tests all of it on a real ClickHouse server. It has not run in production, because there is no production cluster yet, so rollups are off by default and the public site reads the public dataset.

The work that needs a cluster moved to 0.5, phase 1, with its exit criteria unchanged: data lag under 2 hours for 30 days, 95% of rollup requests under 800 ms, and no unalerted gap. See [ADR 0010](adr/0010-server-checks-after-0-3.md).

## Phase plan for the version in progress

### 0.4 Assistant

| Phase          | Tag              | Work                                          | Done when                                                                                                |
| -------------- | ---------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 1 Measurement  | `v0.4.0-alpha.N` | Accuracy evaluation, self-correcting queries. | CI scores the built-in rules; the model can be scored with one command ([evaluation.md](evaluation.md)). |
| 2 Conversation | `v0.4.0-beta.N`  | Follow-up questions, "Explain this chart".    | Follow-ups have reference questions of their own.                                                        |
| 3 Reports      | `v0.4.0-rc.N`    | Due-diligence report.                         | Exit criteria in FEATURE_MAP.md met, including 90% measured for the model.                               |

## Changing the plan

Plans change. To move, add or drop a feature:

1. Edit `web/js/features.js` (release, priority, description) and, if needed, the version's phases or exit criteria.
2. Run `npm run docs` to regenerate FEATURE_MAP.md. CI fails if you forget.
3. Explain the reason in the pull request. If it changes a version's scope, also record it in an ADR under `docs/adr/`.
