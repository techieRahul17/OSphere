# Architecture decision records

Each record captures one decision: the context, what was decided, and what follows from it. Records are never edited after acceptance; a later record supersedes an earlier one.

| ADR                                        | Decision                                                                       | Status   |
| ------------------------------------------ | ------------------------------------------------------------------------------ | -------- |
| [0001](0001-clickhouse-over-http.md)       | Talk to ClickHouse over its HTTP interface with typed parameters               | Accepted |
| [0002](0002-no-frontend-framework.md)      | Build the web app without a front-end framework or build step                  | Accepted |
| [0003](0003-fixed-data-end.md)             | Measure every window from a configurable data end, not the clock               | Accepted |
| [0004](0004-optional-model-with-rules.md)  | The assistant model is optional; rules answer when it is absent or fails       | Accepted |
| [0005](0005-release-model.md)              | Versions in three phases, released as pre-release tags from `develop`          | Accepted |
| [0006](0006-contract-first-api.md)         | The API contract is an OpenAPI document with closed schemas, enforced by tests | Accepted |
| [0007](0007-exactly-once-hourly-ingest.md) | Load GH Archive hour by hour, tracked in a load log                            | Accepted |
| [0008](0008-rollups-behind-a-switch.md)    | Read from rollups behind a switch, with raw data as the reference              | Accepted |
| [0009](0009-health-score.md)               | A relative health score with equal weights                                     | Accepted |
| [0010](0010-server-checks-after-0-3.md)    | Release 0.3 before the data platform is proven in production                   | Accepted |

To add one, copy the structure of an existing record, number it sequentially, and link it here.
