# Working in this repository

Instructions for coding agents and for people. Read this before changing anything. The process around it is described in [docs/agentic-development.md](docs/agentic-development.md) and [docs/release-process.md](docs/release-process.md).

## Product in one paragraph

OSphere is an analytics site for public GitHub activity. A Node.js server (`server/`) serves a single-page app (`web/`, no build step) and a JSON API under `/api`, and reads the `github_events` table from ClickHouse over HTTP. An optional model turns questions into SQL and writes repository summaries; built-in rules do both when no model is available.

## Commands

```
npm ci                 install
npm start              run on http://localhost:4317 (public ClickHouse playground, no credentials needed)
npm run check          lint + all tests with coverage gates + docs check. Must pass before you ask for review.
npm run test:clickhouse  schema, loader and queries on a real server (needs OSPHERE_TEST_CLICKHOUSE_URL; CI has one)
npm run test:e2e       browser tests (needs `npx playwright install chromium` once)
npm run format         fix formatting
npm run docs           regenerate FEATURE_MAP.md after editing web/js/features.js
npm run ingest         GH Archive loader for an owned cluster (docs/ingest.md)
```

## Rules

### Queries and data

- Never build SQL from input. Catalog queries in `server/queries.js` use ClickHouse parameters: `{repo:String}` in the SQL, the value in the params object. `tests/integration/security.test.js` fails otherwise.
- Every time window ends at `dataEnd()`, never `now()` or `today()` (ADR 0003).
- Merged pull requests: use `MERGED_PR` from `server/queries.js`. The source changed how merges are recorded in 2025; see [docs/data-notes.md](docs/data-notes.md) before using any pull request or push field.
- Exclude automation accounts when ranking people (`BOT_FILTER`).
- Filter on `event_type` first and bound time ranges: the table has 11 billion rows.
- A new catalog query needs a fixture in `tests/helpers/mock-clickhouse.js`.

### API

- Every endpoint is listed in `API_ROUTES` in `server/app.js` and documented in `contracts/openapi.json`. Response schemas are closed: adding or renaming a field means updating the contract in the same change.
- Validate input at the boundary and return 400 with a sentence a person can act on.
- Error messages are plain sentences: what happened and what to do. No stack traces to clients.

### Web

- All interpolated values go through `esc()` (or helpers that use it). No inline scripts, no inline event handlers, no third-party scripts, fonts or styles: the Content Security Policy forbids them and browser tests fail on violations.
- Pure logic belongs in modules without DOM access (`ui.js`, `chartplan.js`, `dial.js`) so it can be unit-tested.
- Design language: slate surfaces, IBM Plex, amber only for stars and primary actions. No emoji, no gradients, no decorative icons. Sentence case for all labels. Copy describes what things do in plain words.

### Product data

- Features and releases live in `web/js/features.js`. When a feature ships, set its `status` to `live` and run `npm run docs`.

### Assistant

- Model calls live in `server/ai/index.js`; deterministic fallbacks in `server/ai/rules.js` (questions) and `server/ai/brief.js` (summaries). After changing a rule, the prompt or the model, run `npm run eval` (docs/evaluation.md). Every path must keep working with `OSPHERE_AI=off`.
- All generated SQL goes through `guardSql()`.
- Do not change prompts or model settings without updating `tests/integration/assistant-model.test.js`; from version 0.4, also run the evaluation suite.

## Workflow

1. Work on `feature/<issue>-<slug>` (or `fix/`, `docs/`, ...) from `develop`. Never commit to `main` or `develop` directly.
2. One issue per branch. Keep changes focused; do not reformat unrelated code.
3. Add or update tests with every behaviour change. Test names describe behaviour.
4. Add a user-facing line under `## [Unreleased]` in `CHANGELOG.md`.
5. Run `npm run check`. For UI changes, run the app and look at the result, then `npm run test:e2e`.
6. Commit messages and pull request titles follow Conventional Commits: `feat(api): add lifecycle endpoint`. The person directing the work is the author; agents add a `Co-Authored-By:` trailer.
7. In the pull request, say what you could not verify.

## Do not

- Push to `main` or `develop`, create tags, or merge pull requests.
- Edit `.github/workflows/` permissions, branch protection, or secrets.
- Add a dependency without explaining why the standard library is not enough.
- Commit `.env`, credentials, or generated reports (`coverage/`, `playwright-report/`, `test-results/`).
- Disable or weaken a test to make a change pass.
