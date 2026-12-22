# Testing

## Suites

| Suite       | Command                    | What it covers                                                                                                                                                                                                                                                                                       | Runs                       |
| ----------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Unit        | `npm run test:unit`        | Pure logic: SQL guard, archive hours and the event transform, ClickHouse client and parameter encoding, rules-based answers, rate limiter, date ranges, UI helpers (escaping, Markdown, SQL highlighting), chart planning, feature map consistency.                                                  | Every pull request         |
| Integration | `npm run test:integration` | The real HTTP server against a mock ClickHouse: every endpoint, validation, error mapping, rate limits, security headers, static files, path traversal, injection, ClickHouse down, the model path against a mock Messages API, the loader against a fake GH Archive and a writable fake ClickHouse. | Every pull request         |
| Contract    | `npm run test:contract`    | Every route is documented in `contracts/openapi.json` and the other way round; every response validates against the schema for its status code; schemas are closed, so undocumented fields fail.                                                                                                     | Every pull request         |
| Browser     | `npm run test:e2e`         | User journeys in Chromium with Playwright against the mock: every page, the command palette, Ask, SQL, Compare, Roadmap filters, keyboard access. Fails on any script error or CSP violation.                                                                                                        | Every pull request         |
| ClickHouse  | `npm run test:clickhouse`  | `clickhouse/schema.sql`, the loader with its restricted role, rollup totals after replays and repairs, and every catalog query, on a real server. Skipped unless `OSPHERE_TEST_CLICKHOUSE_URL` points at a throwaway server.                                                                         | Every pull request         |
| Accuracy    | `npm run eval`             | How often the assistant is right: 200 questions with reference queries, on repeatable data. See [evaluation.md](evaluation.md).                                                                                                                                                                      | Every pull request (rules) |
| Live        | `npm run test:live`        | Smoke tests and a data coverage check against the real data source.                                                                                                                                                                                                                                  | Nightly                    |

`npm test` runs unit, integration and contract tests with coverage and fails below 80% lines, 80% functions or 70% branches. `npm run check` runs lint, `npm test` and the docs check, which is what CI requires.

## The mock ClickHouse

`tests/helpers/mock-clickhouse.js` is a small HTTP server that answers like ClickHouse's HTTP interface. It recognises each catalog query by a distinctive SQL fragment and returns fixtures in `FORMAT JSON` shape. It records every request (SQL text, `param_*` values, settings, user), which is how the security tests prove that input only ever travels as a typed parameter.

Switches: `mock.readonly = 0` emulates a writable user (the client must then add read-only settings); `mock.down = true` answers 503. A free-form query containing `nope` returns a real ClickHouse error message.

When you add a catalog query, add a fixture for it, or the mock returns an empty result and your test will tell you.

## Conventions

- Test names state behaviour: `"a writable user gets read-only and resource limits on every query"`.
- Each test file runs in its own process (`node --test` default). Configuration is read once at import, so a file sets its environment through `startApp({ ... })` before the server is imported.
- No network in unit, integration, contract or browser tests. Avatars are blocked in browser tests, which also exercises the fallback.
- Fix the code, not the test, unless the test asserted something that was never true. Say which in the pull request.

## Adding tests for a feature

1. Logic in a pure function: unit test it.
2. A new endpoint: add it to `API_ROUTES` (the contract test will insist), document it in `contracts/openapi.json`, add success and error cases to `tests/contract/openapi.test.js` and behaviour tests to `tests/integration/api.test.js`.
3. A new page or interaction: add a journey to `tests/e2e/app.spec.js`.
4. A new query against real data: add a live assertion if a schema change upstream could break it.
