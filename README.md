# OSphere

Open-source analytics for GitHub activity, built on ClickHouse.

OSphere answers the questions people ask about open source: which projects are gaining traction, whether a dependency is healthy, who drives a community, and how projects compare. It reads every public GitHub event since 2011 (11 billion rows from GH Archive) and answers in seconds.

- **Explore**: activity in the last 24 hours, trending repositories, rising owners.
- **Repositories**: star history, pull request and issue flow, contribution heatmap, top contributors, a written summary.
- **Developers**: activity over time, contribution rhythm, the projects they work on.
- **Compare**: up to four repositories side by side.
- **Ask**: questions in plain English, answered with one read-only query that is always shown.
- **SQL**: read-only SQL over the full dataset, with execution statistics.
- **Data**: how complete the source is week by week, and the known changes in GitHub's event feed.

## Quick start

Requires Node.js 22 or later.

```
npm ci
npm start
```

Open http://localhost:4317. With no configuration, OSphere reads the free public ClickHouse playground, and the assistant answers with built-in rules.

To let a model write queries and summaries, provide Anthropic credentials before starting: run `ant auth login`, or set `ANTHROPIC_API_KEY`. The sidebar shows which mode is active.

Run in a container:

```
docker build -t osphere .
docker run -p 4317:4317 osphere
```

## Configuration

Copy `.env.example` to `.env` and adjust. The main settings:

| Variable                                 | Default                       | Purpose                                  |
| ---------------------------------------- | ----------------------------- | ---------------------------------------- |
| `CLICKHOUSE_URL`                         | `https://play.clickhouse.com` | ClickHouse HTTP endpoint                 |
| `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | `play`, empty                 | Read-only credentials                    |
| `OSPHERE_DATA_END`                       | `2026-03-01 00:00:00`         | End of every analytics window, or `auto` |
| `OSPHERE_AI`                             | `on`                          | `off` always uses the built-in rules     |

All settings are listed in [docs/architecture.md](docs/architecture.md#configuration).

**About the data window.** The public dataset's coverage drops sharply after February 2026, so every "last N days" window ends on 1 March 2026 by default. On a fully ingested cluster, set `OSPHERE_DATA_END=auto`. See [ADR 0003](docs/adr/0003-fixed-data-end.md).

## Development

| Command                          | What it does                                                             |
| -------------------------------- | ------------------------------------------------------------------------ |
| `npm run dev`                    | Start with automatic restart on changes                                  |
| `npm run check`                  | Lint, all tests with coverage gates, docs in sync: what CI requires      |
| `npm test`                       | Unit, integration and contract tests with coverage                       |
| `npm run test:e2e`               | Browser tests (run `npx playwright install chromium` once)               |
| `npm run test:live`              | Smoke tests against the real data source                                 |
| `npm run lint`, `npm run format` | ESLint and Prettier                                                      |
| `npm run docs`                   | Regenerate FEATURE_MAP.md from `web/js/features.js`                      |
| `npm run ingest -- <command>`    | Load GH Archive into your own cluster ([docs/ingest.md](docs/ingest.md)) |

Contributions follow the branch and release model in [docs/release-process.md](docs/release-process.md); start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Project layout

```
server/            HTTP server, ClickHouse client, query catalog, SQL guard, assistant
web/               Single-page app (no build step)
contracts/         OpenAPI 3.1 contract for /api
clickhouse/        Schema and rollups for a self-hosted cluster
ingest/            GH Archive loader for a self-hosted cluster
tests/             unit, integration, contract, e2e (Playwright), live
docs/              Requirements, roadmap, architecture, testing, release process, ADRs
scripts/           Feature map generator, loader command line
```

## Documentation

- [Requirements](docs/requirements.md): personas, problems found in the data, functional and non-functional requirements
- [Roadmap](docs/roadmap.md) and [feature map](FEATURE_MAP.md): versions, phases and every planned feature
- [Architecture](docs/architecture.md) and [decision records](docs/adr/README.md)
- [Data notes](docs/data-notes.md): what the source data can and cannot tell you
- [Loading GH Archive](docs/ingest.md) into your own cluster
- [Testing](docs/testing.md)
- [Branching, versioning and releases](docs/release-process.md)
- [Agentic development](docs/agentic-development.md)
- [Security policy](SECURITY.md)
- [API contract](contracts/openapi.json)
- [Changelog](CHANGELOG.md)

## License

[Apache License 2.0](LICENSE). Data from [GH Archive](https://www.gharchive.org), hosted by [ClickHouse](https://clickhouse.com).
