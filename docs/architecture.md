# Architecture

OSphere is one Node.js process that serves a static single-page app and a JSON API, and reads from ClickHouse over HTTP. It has five runtime dependencies: the Anthropic SDK, ECharts and three IBM Plex font packages.

```
 Browser                          OSphere (Node.js)                                  Data
┌──────────────────────┐        ┌─────────────────────────────────────────────┐    ┌──────────────────────────┐
│ web/index.html       │  GET   │ server/app.js                               │    │ ClickHouse               │
│ web/js/app.js  ──────┼──/api─▶│  routing, validation, rate limits,          │    │  github_events           │
│  views, router,      │        │  security headers, static files             │    │  (GH Archive, 11B rows)  │
│  command palette     │        │        │                    │               │    │                          │
│ web/js/charts.js     │        │ server/queries.js     server/ai/            │    │  read-only user          │
│  ECharts wrappers    │        │  query catalog         questionToSql ──┐    │    │                          │
│ web/js/chartplan.js  │        │  (typed parameters)    repoBrief       │    │    └──────────────────────────┘
│  result to chart     │        │        │               rules.js        │    │                ▲
│ web/js/ui.js         │        │        ▼               (rules)         ▼    │   HTTP POST    │
│  escaping, format    │        │ server/sqlGuard.js ◀── generated SQL        │   SQL body +   │
└──────────────────────┘        │        │                                    │   param_* args │
                                │        ▼                                    │                │
                                │ server/clickhouse.js ───────────────────────┼────────────────┘
                                │  HTTP client, cache, read-only settings     │
                                └─────────────────────────────────────────────┘
                                                         │ optional
                                                         ▼
                                                 Anthropic Messages API
```

## Modules

| Path                                                                           | Responsibility                                                                                                                                                                                  |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/index.js`                                                              | Process entry: listen, startup log, graceful shutdown.                                                                                                                                          |
| `server/app.js`                                                                | `createApp()`: routes, input validation, rate limiting, error mapping, security headers, static files. Exports `API_ROUTES`, the list the contract test compares with `contracts/openapi.json`. |
| `server/config.js`                                                             | All configuration, read once from the environment (and `.env`), frozen.                                                                                                                         |
| `server/clickhouse.js`                                                         | ClickHouse HTTP client: typed parameters, JSON output, response cache, read-only settings for writable users, readable errors.                                                                  |
| `server/queries.js`                                                            | The query catalog behind every page. No string concatenation of input.                                                                                                                          |
| `server/sqlGuard.js`                                                           | Checks free-form and generated SQL and caps it at 1,000 rows.                                                                                                                                   |
| `server/ai/index.js`                                                           | Optional model calls (structured output for SQL, short summaries) with refusal and error handling.                                                                                              |
| `server/ai/rules.js`, `server/ai/brief.js`                                     | Rules-based answers and summaries used when no model is configured or a call fails. Pure functions.                                                                                             |
| `server/http/rateLimit.js`                                                     | Fixed-window per-client limiter.                                                                                                                                                                |
| `web/js/app.js`                                                                | Hash router and views.                                                                                                                                                                          |
| `web/js/ui.js`, `web/js/chartplan.js`, `web/js/datanotes.js`, `web/js/dial.js` | Pure helpers, unit-tested in Node. `datanotes.js` holds the known source limits that charts mark or caption.                                                                                    |
| `web/js/features.js`                                                           | Feature map and release plan; source for the Roadmap page and FEATURE_MAP.md.                                                                                                                   |
| `ingest/`                                                                      | GH Archive loader for an owned cluster: hour addressing, event transform, ClickHouse writer, exactly-once loading with a load log ([ingest.md](ingest.md)).                                     |
| `scripts/ingest.js`                                                            | Command line for the loader: `load`, `latest`, `gaps`.                                                                                                                                          |
| `clickhouse/schema.sql`                                                        | Schema for a self-hosted cluster: table, projection, daily rollups, read-only role.                                                                                                             |
| `contracts/openapi.json`                                                       | The published API contract.                                                                                                                                                                     |

## Request flow

1. The browser loads `index.html`, the stylesheet, fonts, ECharts and `app.js`, all from the same origin.
2. A view calls one or more `/api/...` endpoints. The server validates path and query values against strict patterns (`REPO_RE`, `LOGIN_RE`, allowed `days`) and returns 400 for anything else before ClickHouse is contacted.
3. The handler calls a catalog function, which sends SQL with `{name:Type}` placeholders and the values as separate `param_name` arguments. ClickHouse substitutes them with type checking, so input cannot change the query's structure.
4. The client caches successful results for 10 minutes, keyed by SQL and parameters.
5. Errors map to status codes: validation 400, unknown 404, rate limit 429, ClickHouse unreachable 503, ClickHouse query error 400 with a cleaned message, anything else 500 with a generic message (details go to the log).

### Ask

1. `POST /api/ask` with a question.
2. With a model configured, the server sends the question with a system prompt that describes the schema and the data caveats, and asks for structured output matching `SQL_SCHEMA` (title, SQL, explanation, chart hint). Without one, or when the call fails or is refused, `rules.js` reads the measure, period, scope and grouping and writes the query. It says so when it cannot. A model query that ClickHouse rejects is sent back once with its error (`server/ai/answer.js`).
3. The SQL goes through `guardSql()`, then runs with the same read-only settings as everything else.
4. The response contains the SQL, the result and the mode (`model` or `rules`). The page always shows the SQL.

## Data window

Every "last N days" is relative to the configured data end (`OSPHERE_DATA_END`, default `2026-03-01 00:00:00`), never `now()`. The public dataset's coverage drops sharply after that date (see [requirements.md](requirements.md), P1). On a fully ingested cluster, `OSPHERE_DATA_END=auto` uses the newest event.

## Security layers

1. **Input validation** at the HTTP boundary.
2. **Typed parameters** for all catalog queries.
3. **SQL guard** for free-form and generated SQL.
4. **Read-only database access**: a read-only user, plus `readonly=2`, execution time and result size limits whenever the user is not already read-only.
5. **Rate limits** on SQL and the assistant.
6. **Browser**: strict Content Security Policy (`script-src 'self'`, no inline scripts or handlers), `X-Frame-Options: DENY`, `nosniff`; all output passes through `esc()`.

## Configuration

| Variable                                 | Default                       | Purpose                                                                                      |
| ---------------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------- |
| `PORT`, `HOST`                           | `4317`, `0.0.0.0`             | Listen address                                                                               |
| `CLICKHOUSE_URL`                         | `https://play.clickhouse.com` | ClickHouse HTTP endpoint                                                                     |
| `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | `play`, empty                 | Credentials (use a read-only user)                                                           |
| `CLICKHOUSE_DATABASE`                    | `default`                     | Database holding `github_events`                                                             |
| `CLICKHOUSE_TIMEOUT_MS`                  | `30000`                       | Per-query timeout                                                                            |
| `OSPHERE_DATA_END`                       | `2026-03-01 00:00:00`         | End of every analytics window, or `auto`                                                     |
| `OSPHERE_ROLLUPS`                        | `off`                         | Read trending, compare, star history and flow from the daily rollups. Needs the owned schema |
| `OSPHERE_GITHUB`, `OSPHERE_GITHUB_TOKEN` | `on`, empty                   | Repository facts and current totals from the GitHub API; 60 requests an hour without a token |
| `OSPHERE_AI`                             | `on`                          | Set `off` to always use the built-in rules                                                   |
| `OSPHERE_AI_MODEL`, `OSPHERE_AI_EFFORT`  | `claude-opus-5-5`, `medium`   | Model settings                                                                               |
| `ANTHROPIC_API_KEY`                      | unset                         | Model credentials (or an `ant auth login` profile)                                           |
| `OSPHERE_RATE_SQL`, `OSPHERE_RATE_ASK`   | `60`, `20`                    | Requests per client per minute; `0` disables                                                 |
| `OSPHERE_TRUST_PROXY`                    | `off`                         | Use `X-Forwarded-For` for rate limiting behind a proxy                                       |
| `OSPHERE_CACHE_TTL_MS`                   | `600000`                      | Response cache lifetime                                                                      |
| `OSPHERE_LOG_REQUESTS`                   | `on`                          | JSON request log lines on stdout                                                             |

The loader has its own settings (`OSPHERE_INGEST_*`, `GHARCHIVE_URL`), listed in [ingest.md](ingest.md#set-up-a-cluster).

## Decisions

Architecture decisions are recorded in [docs/adr](adr/).
