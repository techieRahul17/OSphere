# Contributing

Thank you for helping. This page gets you from a fresh clone to a merged pull request.

## Set up

Requires Node.js 22 or later (`.nvmrc` pins the version CI uses).

```
git clone https://github.com/techieRahul17/osphere.git
cd osphere
npm ci
npx playwright install chromium
npm run check
npm start
```

No credentials are needed: OSphere reads the public ClickHouse playground, and the assistant falls back to built-in rules.

## Before you start

- Look for an existing issue, or open one with the feature or bug template. For anything larger than a small fix, agree on the approach in the issue first.
- Read [AGENTS.md](AGENTS.md). Its rules apply to people too: parameterized queries, the API contract, escaping, the design language.

## Making a change

1. Branch from `develop`: `feature/<issue>-<slug>`, `fix/<issue>-<slug>`, `docs/<slug>` and so on.
2. Write the change with tests. [docs/testing.md](docs/testing.md) explains which suite covers what.
3. Update `contracts/openapi.json` if the API changes, `web/js/features.js` (then `npm run docs`) if a planned feature ships, and `CHANGELOG.md` under `[Unreleased]`.
4. Run `npm run check`.
5. Open a pull request into `develop`. The title must follow [Conventional Commits](https://www.conventionalcommits.org), for example `fix(web): keep heatmap labels on small screens`.

Review looks at correctness, tests, safety (input handling, escaping), and whether the change fits the roadmap. Pull requests are squash-merged.

The full branch, versioning and release model is in [docs/release-process.md](docs/release-process.md).

## Reporting security issues

Do not open a public issue. See [SECURITY.md](SECURITY.md).
