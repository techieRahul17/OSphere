# Changelog

All notable changes to OSphere are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html). How versions, phases and tags relate is described in [docs/release-process.md](docs/release-process.md).

## [Unreleased]

## [0.4.0-alpha.1] - 2026-12-23

The first test build of version 0.4: the assistant's accuracy is measured, and its answers without a model are far better. The model itself has not been scored yet, because that needs an API key.

### Added

- Accuracy evaluation of the assistant (`npm run eval`): 200 questions with reference queries. CI scores the built-in rules on every change. `docs/evaluation.md` has the scores and how to read them.
- When ClickHouse rejects a query the model wrote, the error is sent back once for a corrected query. The answer shows both. `POST /api/ask` has a new field, `corrected`.

### Changed

- The assistant's built-in rules, used without a model, now read the measure, period, repository, owner, person and grouping. They answer 76% of questions they were not developed on, up from 3%.
- The built-in rules say so when they do not understand a question, or when GitHub events do not hold the answer. Before, they showed the most starred repositories without a word.

### Fixed

- The assistant leaves out the same automated accounts as the rest of the site. It missed accounts ending in `-bot` and three others.

## [0.3.0] - 2026-12-23

Repository intelligence: how healthy a project is, how fast it responds, and who carries it. This is the first final release since 0.1.1, and it includes the work previewed as 0.2.

The tools for running OSphere on your own ClickHouse cluster (loader, rollups, coverage monitor) are included. They are tested on a real server in CI but have not run in production yet, and rollups are off by default. The site reads the public dataset, up to 28 February 2026.

### Added

- Health score from 0 to 100 with every input and the query behind it. The formula, scales and limits are in `docs/health-score.md`.
- Time to first review and time to merge, per month, with the sample they rest on.
- Bus factor: how few people opened half of the merged pull requests, and who they are.
- Star authenticity: the share of stars from accounts that did nothing else, next to the share across GitHub.
- Releases and the pull requests merged between them.
- Rank among the 300 repositories nearest in stars and age.
- Comparison by age, from each repository's first month.
- Description, language, license, topics and current star count from GitHub.
- Data page: weekly coverage of the source with its known changes marked.
- Explore shows the day as a dial; the SQL page lists useful columns.
- For your own cluster: hourly loader (`npm run ingest`), reads from daily rollups (`OSPHERE_ROLLUPS=on`) and a coverage monitor.

### Changed

- Refreshed interface, with navigation at the bottom of the screen on phones and text alternatives for every chart.
- Pages load about 3.4 times less data.

### Fixed

- Rankings of people no longer include the `Copilot` account.
- Secondary text meets WCAG AA contrast on every surface.
- The container image builds again.

### Known limits

- The source has dropped events since mid-2025 and recorded no merges from 9 October to 1 December 2025. Figures state their sample. See `docs/data-notes.md`.
- A renamed repository starts at its rename.

## [0.3.0-rc.1] - 2026-12-23

Release candidate for version 0.3: releases and the work between them, comparison by age, and rank among similar repositories. The project owner has reviewed the health score formula. Version 0.2 still waits for a production cluster (docs/roadmap.md).

### Added

- Repository pages rank activity among the 300 repositories nearest in stars and age. `GET /api/repo/{owner}/{name}/peers` serves the same.
- The comparison can line repositories up by age, so a young project can be compared with the first months of an older one.
- Repository pages show releases: how often they come, and the pull requests merged between them. `GET /api/repo/{owner}/{name}/releases` serves the same.

## [0.3.0-beta.1] - 2026-12-23

A health score people can check, and a check of who gave the stars. The score averages five parts with equal weight; docs/health-score.md has the formula, the measured scales and the limits. Version 0.2 still waits for a production cluster (docs/roadmap.md).

### Added

- Repository pages show a health score from 0 to 100: the plain average of review speed, merge rate, contributor growth, bus factor and release frequency. Every input is shown, and the query opens on the SQL page. `docs/health-score.md` has the formula; `GET /api/repo/{owner}/{name}/health` serves the same.
- Repository pages can check who gave the stars: the monthly share from accounts that did nothing else, next to the share across GitHub. `GET /api/repo/{owner}/{name}/star-accounts` serves the same.

## [0.3.0-alpha.1] - 2026-12-23

The first test build of version 0.3: how fast a repository reviews and merges, and how many people it depends on. It also contains everything in 0.2 so far; 0.2 itself waits for a production cluster (docs/roadmap.md).

### Added

- Repository pages show the bus factor: how few people opened half of the merged pull requests, the share of the top 1, 3 and 5 over two years, and who they are. `GET /api/repo/{owner}/{name}/bus-factor` serves the same.
- Repository pages show the time to first review and the time to merge: median and 90th percentile per month, with the number of pull requests they rest on. `GET /api/repo/{owner}/{name}/lifecycle` serves the same.
- Repository pages show the description, language, license, topics and current star count from GitHub, and the new address of a repository that moved. `GET /api/repo/{owner}/{name}/metadata` serves the same. Set `OSPHERE_GITHUB_TOKEN` for more than 60 lookups an hour, or `OSPHERE_GITHUB=off` to disable it.

### Fixed

- Rankings of people no longer include the `Copilot` account, which the automation filter missed.

## [0.2.0-beta.1] - 2026-12-22

The second test build of version 0.2: reads from daily rollups, and a monitor for drops in event coverage. The coverage alert passes its drill. Still open: response times under 800 ms at the 95th percentile, and the seven-day load from phase 1, both of which need a real cluster.

### Added

- `OSPHERE_ROLLUPS=on` reads trending, compare, star history and monthly flow from the daily rollups on your own cluster. The numbers are the same; CI compares both on a real ClickHouse. See ADR 0008.
- Coverage monitor (`npm run ingest -- coverage`): compares each event type with its median over the previous 28 days and reports drops. The daily ingest workflow opens an issue when it finds one.

### Fixed

- The ingest command returns its real exit code on Windows, where it could abort with 127 after finishing.

## [0.2.0-alpha.1] - 2026-12-22

The first test build of version 0.2: the loader for an owned ClickHouse cluster, and a refreshed interface. Still open before phase 1 is done: seven days of hourly loads on a real cluster without an unexplained gap.

### Added

- Explore opens with the day as a dial: 24 hours around a ring, stacked by event type, readable by pointing, touch or arrow keys.
- SQL page: a list of the columns people use most, with notes on gaps; selecting one inserts it.
- Compare: repository names at the end of their lines, and bars in the scorecard.
- Roadmap: how many of each version's features are live.
- CI applies the schema to a real ClickHouse, loads an hour with the loader's own role and runs every catalog query on it. It also builds and starts the container image, and runs on working branches.
- Data page and `GET /api/coverage`: weekly stars, pull requests and events for the last two years of the source, with its known changes marked, so readers can see why analytics windows end where they do. The sidebar's data date links to it.
- GH Archive loader for an owned ClickHouse cluster (`npm run ingest`): loads each archive hour exactly once, repairs interrupted hours, replays ranges and reports gaps. Handles both the full and the trimmed event payloads. See docs/ingest.md.
- Panels that fail to load show a Try again button.
- Every chart has a one-sentence text alternative for screen readers, such as the total stars and the busiest month.

### Changed

- Refreshed interface: deeper surfaces, larger headings and figures, two-line repository rows, star charts drawn in amber, and a header that stays in reach while scrolling.
- On phones the main navigation is a bar at the bottom of the screen.
- Chart legends stay on one row and scroll instead of wrapping into the plot on small screens.
- Pages load about 3.4 times less data: scripts, styles and large API responses are compressed with Brotli or gzip, and static files are revalidated with ETags instead of downloaded again.

### Fixed

- The loader works on current ClickHouse servers. Its status query reused a column name as an alias, which they reject.
- Rising owners no longer runs the account and repository names together.
- Reloading an archive hour no longer counts it twice in the daily rollups. The loader now clears the hour from the rollups as well as from the raw events.
- The container image builds again: `.dockerignore` excluded the loader script the image copies.
- Secondary text (notes, labels, chart axes) meets WCAG AA contrast on every surface: 4.7:1 or better, up from 3.75:1.
- The navigation marks the current page for screen readers. It set an empty `aria-current`, which means false.

## [0.1.1] - 2026-12-22

### Fixed

- Merged pull requests are counted again after October 2025. GH Archive now records merges as a separate `merged` action, which OSphere did not count, so recent merged totals read zero. Charts covering October and November 2025, when the source has no merge data, now say so. See [docs/data-notes.md](docs/data-notes.md).

## [0.1.0] - 2026-12-22

The first release: analytics for public GitHub activity on ClickHouse, with the engineering base for the versions that follow.

### Added

- Explore: activity readout for the last 24 hours of the data window, events per hour, trending repositories over 1, 7 or 30 days with daily sparklines, and rising owners ranked by stars gained.
- Repository pages: totals with 30-day growth, star history, pull request and issue flow, contribution heatmap and top contributors, with automation accounts excluded.
- Repository names are corrected to their canonical casing.
- Developer pages: lifetime totals, monthly contributions, contribution rhythm, activity mix and top repositories.
- Compare: cumulative star histories and a scorecard for up to four repositories.
- Ask: questions in plain English answered with one read-only query, with the SQL, a chart and execution statistics. Works with a configured model or with built-in rules.
- Repository summaries in four parts: momentum, community, delivery and watch.
- SQL page: read-only SQL over the full events table with examples and execution statistics.
- Roadmap page and FEATURE_MAP.md generated from one source of truth.
- Command palette (Ctrl K or /) for repositories, developers, pages and questions.
- JSON API under `/api` described by an OpenAPI 3.1 contract, with `/api/live` and `/api/health`.
- Safety: typed query parameters, SQL guard, read-only database settings, per-client rate limits, strict Content Security Policy and security headers.
- Unit, integration, contract, browser and live test suites with coverage gates.
- CI, release, nightly and security workflows; container image; contributor and agent guides.

### Notes

- Analytics windows end on 1 March 2026 because the public dataset's coverage drops after that date. See [ADR 0003](docs/adr/0003-fixed-data-end.md).
- Merged pull requests are detected with `merged_at`, because the public dataset stopped filling the `merged` flag in 2024.

[Unreleased]: https://github.com/techieRahul17/osphere/compare/v0.4.0-alpha.1...develop
[0.4.0-alpha.1]: https://github.com/techieRahul17/osphere/compare/v0.3.0...v0.4.0-alpha.1
[0.3.0]: https://github.com/techieRahul17/osphere/compare/v0.1.1...v0.3.0
[0.3.0-rc.1]: https://github.com/techieRahul17/osphere/compare/v0.3.0-beta.1...v0.3.0-rc.1
[0.3.0-beta.1]: https://github.com/techieRahul17/osphere/compare/v0.3.0-alpha.1...v0.3.0-beta.1
[0.3.0-alpha.1]: https://github.com/techieRahul17/osphere/compare/v0.2.0-beta.1...v0.3.0-alpha.1
[0.2.0-beta.1]: https://github.com/techieRahul17/osphere/compare/v0.2.0-alpha.1...v0.2.0-beta.1
[0.2.0-alpha.1]: https://github.com/techieRahul17/osphere/compare/v0.1.1...v0.2.0-alpha.1
[0.1.1]: https://github.com/techieRahul17/osphere/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/techieRahul17/osphere/releases/tag/v0.1.0
