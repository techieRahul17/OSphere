# Requirements

This document records who OSphere is for, the problems it solves, and the requirements that follow. Every requirement has an identifier so issues, pull requests and tests can refer to it.

## Context

OSS Insight, the most widely used free analytics site for GitHub activity, has shut down. Its users still need the same answers: which projects are gaining traction, whether a dependency is healthy, who drives a community, how two projects compare. GitHub itself only shows current totals for a single repository, with no history, no comparison and no cross-repository view.

The raw material is public: GH Archive records every public GitHub event since 2011, and ClickHouse hosts it as the `github_events` table (11.2 billion rows at the time of writing) on a free, read-only playground. OSphere turns that table into a product.

## Personas

| Persona                                      | Typical question                                                  | What they need from OSphere                                                                          |
| -------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **Maintainer**                               | Is my project growing, and is my review queue keeping up?         | Star and contributor trends, pull request flow, response times, a link they can share with sponsors. |
| **Adopter** (engineer choosing a dependency) | Is this library alive, and will it still be maintained next year? | Recent activity, merge and close rates, bus factor, a comparison against alternatives.               |
| **Developer advocate / OSPO**                | How is our ecosystem doing against competitors?                   | Head-to-head comparisons, organization roll-ups, exportable data.                                    |
| **Investor or analyst**                      | Which projects are breaking out before everyone notices?          | Breakout signals, authenticity checks on stars, historical context.                                  |
| **Researcher / journalist**                  | What does the data say about open source as a whole?              | Free-form SQL with clear provenance, reproducible numbers.                                           |

## Problems observed in the data

These were measured against the public dataset while building version 0.1. Each one shapes a requirement below.

| ID  | Problem                                                                                                                                                                                    | Evidence                                                                                                                                                                                        | Consequence for the product                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **Coverage drops at the source.** GitHub's public event feed, archived by GH Archive, thins out from March 2026 and again from October 2026.                                               | Stars per hour fell from about 3,250 (February 2026) to about 960 (April) and 260 (November); the playground matches GH Archive exactly for the hours checked ([data-notes.md](data-notes.md)). | "Last N days" against `now()` would show a false collapse. Every window must end at a configurable data end, coverage must be monitored, and complete recent counts need a second source such as the GitHub API. |
| P2  | **The source changed how merges are recorded.** The `merged` flag is empty from 2024; from October 2025 merges stopped appearing, then returned in December as a separate `merged` action. | Monthly merges read about 2.9 million until September 2025, zero in November, and about 2.2 million from December as `action = 'merged'`.                                                       | Merge metrics must accept every format, everywhere, including generated SQL, and charts must say where the source has no data ([data-notes.md](data-notes.md)).                                                  |
| P3  | **Automation dominates activity counts.**                                                                                                                                                  | `dependabot` alone opens about 100,000 pull requests a week; `pull[bot]`, Copilot and Renovate add more.                                                                                        | People rankings must exclude bots; "hot developers" by pull requests is meaningless, so OSphere ranks owners by stars instead.                                                                                   |
| P4  | **Repository names are case-sensitive** in the data, but not on GitHub.                                                                                                                    | `FACEBOOK/react` returns nothing.                                                                                                                                                               | Look up the canonical casing and redirect.                                                                                                                                                                       |
| P5  | **Review events are sparse** in recent data.                                                                                                                                               | `PullRequestReviewEvent` volume in 2026 is a fraction of earlier years.                                                                                                                         | Review-based metrics (time to first review) need their own data source or a clear caveat (version 0.3).                                                                                                          |
| P6  | **Stars can be bought.**                                                                                                                                                                   | Star bursts from new, single-purpose accounts are a known pattern.                                                                                                                              | A star authenticity check is a version 0.3 requirement.                                                                                                                                                          |
| P7  | **Natural-language answers can be wrong in plausible ways.**                                                                                                                               | A model can write valid SQL that measures the wrong thing.                                                                                                                                      | Always show the SQL, keep a rules-based fallback, and measure accuracy with an evaluation suite before adding capability (version 0.4).                                                                          |

## Functional requirements

Status reflects version 0.1.0. The full list of features per release is in [FEATURE_MAP.md](../FEATURE_MAP.md).

| ID    | Requirement                                                                                                                   | Release | Status  |
| ----- | ----------------------------------------------------------------------------------------------------------------------------- | ------- | ------- |
| FR-1  | Show activity totals for the last 24 hours of the data window, with an hourly breakdown by event type.                        | 0.1     | Done    |
| FR-2  | Rank repositories by new unique stargazers over 1, 7 or 30 days, with a daily sparkline.                                      | 0.1     | Done    |
| FR-3  | Rank owners by stars gained, excluding repositories with fewer than 5 new stargazers.                                         | 0.1     | Done    |
| FR-4  | Search repositories and developers by name from anywhere (command palette).                                                   | 0.1     | Done    |
| FR-5  | For any repository: totals, 30-day growth, star history, pull request and issue flow, contribution heatmap, top contributors. | 0.1     | Done    |
| FR-6  | Redirect a repository name to its canonical casing (P4).                                                                      | 0.1     | Done    |
| FR-7  | For any developer: totals, event mix, monthly activity, heatmap, top repositories.                                            | 0.1     | Done    |
| FR-8  | Compare 2 to 4 repositories: cumulative stars and a scorecard.                                                                | 0.1     | Done    |
| FR-9  | Answer a question in plain English with one read-only query; always show the SQL.                                             | 0.1     | Done    |
| FR-10 | Write a four-part summary of a repository from its metrics.                                                                   | 0.1     | Done    |
| FR-11 | Run read-only SQL with execution statistics.                                                                                  | 0.1     | Done    |
| FR-12 | Every assistant feature works without a model (rules-based fallback).                                                         | 0.1     | Done    |
| FR-13 | Every view has a shareable URL.                                                                                               | 0.1     | Done    |
| FR-14 | Hourly ingest with gap detection and replay; coverage alerts (P1).                                                            | 0.5     | Planned |
| FR-15 | Pull request lifecycle, bus factor, health score, star authenticity (P5, P6).                                                 | 0.3     | Done    |
| FR-16 | Natural-language accuracy evaluation in CI (P7).                                                                              | 0.4     | Planned |

## Non-functional requirements

| ID     | Area          | Requirement                                                                                                                                                                                                  | How it is verified                                                                                |
| ------ | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| NFR-1  | Safety        | User input never becomes SQL text. Catalog queries use typed parameters only.                                                                                                                                | `tests/integration/security.test.js` asserts that hostile input appears only in `param_*` values. |
| NFR-2  | Safety        | Free-form and generated SQL: one SELECT, no external table functions, no system tables, no settings overrides, at most 1,000 rows. The database user is read-only regardless.                                | `tests/unit/sqlGuard.test.js`; read-only settings in `tests/unit/clickhouse.test.js`.             |
| NFR-3  | Safety        | Strict Content Security Policy with no inline scripts; no third-party scripts or fonts.                                                                                                                      | `tests/integration/security.test.js`; browser tests fail on any CSP violation.                    |
| NFR-4  | Abuse         | Per-client rate limits on SQL (60/min) and the assistant (20/min), configurable.                                                                                                                             | `tests/integration/rate-limit.test.js`                                                            |
| NFR-5  | Resilience    | When ClickHouse is down the app stays up, reports it on `/api/health`, and answers 503 with a readable message. `/api/live` never depends on ClickHouse.                                                     | `tests/integration/unreachable.test.js`                                                           |
| NFR-6  | Resilience    | Model failures (refusal, error, rejected credentials) fall back to rules with a notice; rejected credentials stop further calls.                                                                             | `tests/integration/assistant-model.test.js`                                                       |
| NFR-7  | Performance   | Catalog endpoints p95 under 2.5 s on the public playground, under 800 ms on rollups (0.5). Similar repositories and star accounts read far more data and take 2 to 6 s. Responses are cached for 10 minutes. | Live smoke tests (nightly); load testing in 1.0.                                                  |
| NFR-8  | Compatibility | The API matches `contracts/openapi.json`. A change to a response shape is a contract change and needs a version bump.                                                                                        | `tests/contract/openapi.test.js` (closed schemas).                                                |
| NFR-9  | Accessibility | Keyboard navigation everywhere, visible focus, one `h1` per page, labelled controls, reduced-motion support. WCAG 2.2 AA audit in 1.0.                                                                       | `tests/e2e/app.spec.js`                                                                           |
| NFR-10 | Quality       | Line coverage at or above 80% for server and shared front-end modules; lint and format checks pass.                                                                                                          | CI gates                                                                                          |
| NFR-11 | Operability   | Structured JSON request logs, graceful shutdown, health and liveness endpoints, container image with a health check.                                                                                         | Dockerfile, `server/index.js`                                                                     |
| NFR-12 | Privacy       | Only public GitHub data. No tracking, no third-party analytics, no cookies.                                                                                                                                  | Code review; CSP `connect-src 'self'`.                                                            |

## Risks

| Risk                                                            | Likelihood | Impact | Mitigation                                                                                                                  |
| --------------------------------------------------------------- | ---------- | ------ | --------------------------------------------------------------------------------------------------------------------------- |
| The public playground changes, throttles or disappears.         | Medium     | High   | Version 0.5 moves to an owned cluster; the schema is already in `clickhouse/schema.sql`. Nightly live tests detect changes. |
| Dataset coverage silently degrades again.                       | High       | High   | Fixed data end today; coverage monitor built, in production with 0.5; nightly coverage check now.                           |
| Generated SQL is wrong but plausible.                           | Medium     | Medium | SQL always visible; guard; evaluation suite before new assistant features.                                                  |
| Cost or abuse of the model endpoint.                            | Medium     | Medium | Rate limits; model is optional; `OSPHERE_AI=off`.                                                                           |
| Metric definitions are disputed (for example the health score). | Medium     | Medium | Publish formulas, show inputs, make every number reproducible from the SQL page.                                            |

## Success metrics

| Metric                                               | Target at 1.0 |
| ---------------------------------------------------- | ------------- |
| Weekly active users                                  | 10,000        |
| Repository pages viewed per visit                    | 3 or more     |
| Assistant answers that run without error             | 95%           |
| Assistant execution accuracy on the evaluation suite | 90%           |
| Availability                                         | 99.9% monthly |
| p95 page data load                                   | under 1 s     |
