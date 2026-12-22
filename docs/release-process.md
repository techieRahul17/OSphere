# Branching, versioning and releases

This is the one place that explains how code moves from an idea to a tagged release. If something here and a workflow file disagree, the workflow file is wrong: open an issue.

## Version numbers

OSphere uses [Semantic Versioning](https://semver.org): `MAJOR.MINOR.PATCH`.

- While the major version is 0, each **minor** version is a planned release with a theme (0.2 Data platform, 0.3 Repository intelligence, and so on; see [roadmap.md](roadmap.md)).
- **Patch** versions (0.2.1, 0.2.2) are fixes to a released minor version. They never add features.
- 1.0.0 is general availability. After it, breaking API changes need a new major version.

Each minor version is built in **three phases**. Finishing a phase produces a pre-release tag, so every phase has a version anyone can install and test:

| Phase | Tag              | Meaning                                                                                                        |
| ----- | ---------------- | -------------------------------------------------------------------------------------------------------------- |
| 1     | `v0.2.0-alpha.N` | First phase complete. Features work end to end; rough edges expected.                                          |
| 2     | `v0.2.0-beta.N`  | Second phase complete. Feature complete for the phases so far; API shapes stable unless a bug forces a change. |
| 3     | `v0.2.0-rc.N`    | Release candidate. All P0 features of the version are in; only fixes from here.                                |
| done  | `v0.2.0`         | The version's exit criteria are met.                                                                           |

`N` starts at 1 and increases if a phase needs another build (`-beta.2`). SemVer orders these correctly: `0.2.0-alpha.1 < 0.2.0-alpha.2 < 0.2.0-beta.1 < 0.2.0-rc.1 < 0.2.0`.

The API contract follows the same number: `info.version` in `contracts/openapi.json` must equal `version` in `package.json` (a test enforces this). A change to a response shape is a contract change and is called out in the changelog.

## Branches

```
main         o-------------------------o----------------o-------->   tags: v0.1.0, v0.2.0, v0.2.1
              \                       / \              /
release/v0.2   \                 o---o   \            /
                \               /     \   \          /
hotfix/v0.2.1    \             /       \   o--------o
                  \           /         \          \
develop     o------o--o--o---o-----o-----o----------o------------>   tags: v0.2.0-alpha.1, -beta.1, -rc.1
                    \   /  \   /
feature/*            o-o    o-o
```

| Branch                                              | Created from | Merges into                      | Purpose                                                                    | Protected |
| --------------------------------------------------- | ------------ | -------------------------------- | -------------------------------------------------------------------------- | --------- |
| `main`                                              |              |                                  | What is released. Every commit on `main` is a release tag or a back-merge. | Yes       |
| `develop`                                           | `main`       |                                  | Integration of finished work. Phase pre-releases are tagged here.          | Yes       |
| `feature/<issue>-<slug>`                            | `develop`    | `develop`                        | New behaviour. One feature per branch.                                     | No        |
| `fix/<issue>-<slug>`                                | `develop`    | `develop`                        | Bug fixes for unreleased work.                                             | No        |
| `docs/…`, `test/…`, `chore/…`, `ci/…`, `refactor/…` | `develop`    | `develop`                        | Non-feature changes.                                                       | No        |
| `release/v<major>.<minor>`                          | `develop`    | `main`, then back into `develop` | Stabilises a version after its release candidate. Only fixes.              | Yes       |
| `hotfix/v<major>.<minor>.<patch>`                   | `main`       | `main`, then back into `develop` | Urgent fix to a released version.                                          | No        |

Branch names use the issue number where there is one: `feature/42-pr-lifecycle`, `fix/57-heatmap-timezone`.

### How changes are merged

- Pull requests into `develop` are **squash-merged**. The pull request title becomes the commit message, so it must follow Conventional Commits (CI checks it).
- `release/*` and `hotfix/*` merge into `main` with a **merge commit**, so the release is one visible point in history, and the tag goes on that commit.
- After every merge into `main`, `main` is merged back into `develop`.

### Branch protection (set once in GitHub settings)

For `main` and `develop`:

- Require a pull request before merging, with 1 approval from a code owner.
- Require status checks: `Lint`, `Test (Node 22)`, `Test (Node 24)`, `Browser tests`, `Real ClickHouse`, `Container image builds`, `Docs in sync`, `Pull request title`, `CodeQL`.
- Require branches to be up to date before merging.
- Block force pushes and deletion.
- For `main` only: restrict who can push to release managers.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org) in the form `type(scope): summary`:

| Type       | Use for                                                         | Version effect                            |
| ---------- | --------------------------------------------------------------- | ----------------------------------------- |
| `feat`     | New behaviour users can see                                     | Minor (in 0.x, part of the planned minor) |
| `fix`      | Bug fixes                                                       | Patch                                     |
| `perf`     | Faster, same behaviour                                          | Patch                                     |
| `refactor` | Code change with no behaviour change                            | None                                      |
| `test`     | Tests only                                                      | None                                      |
| `docs`     | Documentation only                                              | None                                      |
| `build`    | Dependencies, Dockerfile, packaging                             | None                                      |
| `ci`       | Workflows                                                       | None                                      |
| `chore`    | Anything else that does not touch `server/` or `web/` behaviour | None                                      |
| `revert`   | Reverting a previous commit                                     | Depends                                   |

Scopes: `api`, `web`, `assistant`, `sql`, `data`, `contract`, `deps`, `ci`, `docs`. A breaking change adds `!` (`feat(api)!: rename days to window`) and a `BREAKING CHANGE:` footer.

Summaries are imperative and lower case, under 72 characters: `feat(web): add bus factor panel to repository page`.

### Authorship

The person responsible for a change is the commit **author**. Tools or agents that helped are credited with a trailer, never as the author:

```
feat(api): add pull request lifecycle endpoint

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```

## What CI/CD does, by event

| Event                               | Workflow             | Jobs                                                                                                                       | Result                                                                                    |
| ----------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Pull request to `develop` or `main` | `ci.yml`             | Lint, tests on Node 22 and 24 with coverage gates, browser tests, docs in sync, dependency audit, PR title check           | Required checks; merge is blocked until green                                             |
| Pull request, push, weekly          | `codeql.yml`         | CodeQL security analysis of JavaScript                                                                                     | Alerts in the Security tab                                                                |
| Push to `develop`                   | `ci.yml`, `edge.yml` | Same checks, then build and push the container image                                                                       | `ghcr.io/<owner>/osphere:edge`                                                            |
| Tag `v*`                            | `release.yml`        | Re-run all checks at the tag, create the GitHub Release with notes from `CHANGELOG.md`, build and push the container image | Release page; image tags `0.2.0`, `0.2`, `latest` (final) or `0.2.0-beta.1` (pre-release) |
| Every night, and on demand          | `nightly.yml`        | Live smoke tests and the data coverage check against the real data source                                                  | Opens an issue when they fail                                                             |
| Weekly                              | Dependabot           | Update npm packages and GitHub Actions                                                                                     | Pull requests into `develop`                                                              |

Pre-release tags (anything with a `-`) are published as GitHub pre-releases and never move `latest`.

## Step by step

### Ship a feature

1. Pick or open an issue that has acceptance criteria. Note the requirement or feature it belongs to.
2. `git switch develop && git pull && git switch -c feature/42-pr-lifecycle`
3. Build it with tests. Run `npm run check` (lint, all tests, docs in sync) before pushing.
4. If the feature changes the API, update `contracts/openapi.json` in the same pull request.
5. If it ships a planned feature, set its `status` to `live` in `web/js/features.js` and run `npm run docs`.
6. Add a line under `## [Unreleased]` in `CHANGELOG.md`.
7. Open a pull request into `develop` with a Conventional Commit title. Fill in the template.
8. After review and green checks, squash-merge.

### Close a phase

1. On a branch from `develop`, set `version` in `package.json` and `info.version` in `contracts/openapi.json` to `0.2.0-beta.1`, and move the `[Unreleased]` entries in `CHANGELOG.md` under a new heading `## [0.2.0-beta.1] - YYYY-MM-DD`. The release workflow refuses a tag that does not match all three.
2. Merge it as `chore(release): 0.2.0-beta.1` through a pull request.
3. Tag the merge commit and push the tag:
   ```
   git switch develop && git pull
   git tag -a v0.2.0-beta.1 -m "v0.2.0-beta.1"
   git push origin v0.2.0-beta.1
   ```
4. `release.yml` publishes the pre-release and the image. Announce what to test.

### Release a version

1. When the release candidate has had no blocking issues for a week, cut the release branch: `git switch -c release/v0.2 develop`.
2. On the branch: set `version` in `package.json` and `info.version` in `contracts/openapi.json` to `0.2.0`, move the changelog entries under `## [0.2.0] - YYYY-MM-DD`, update `status` of the version in `web/js/features.js`, run `npm run docs`. Commit `chore(release): 0.2.0`.
3. Open a pull request from `release/v0.2` into `main`. Merge it with a merge commit.
4. Tag `main`: `git tag -a v0.2.0 -m "v0.2.0" && git push origin v0.2.0`.
5. Merge `main` back into `develop`, then bump `develop` to the next version (`0.3.0-alpha.0` in `package.json` and the contract).

### Hotfix a release

1. `git switch -c hotfix/v0.2.1 v0.2.0`
2. Fix with a test. Bump to `0.2.1`, add a changelog section. Pull request into `main`, merge commit, tag `v0.2.1`.
3. Merge `main` back into `develop`.

## Changelog

`CHANGELOG.md` follows [Keep a Changelog](https://keepachangelog.com). Sections: Added, Changed, Deprecated, Removed, Fixed, Security. Write entries for users, not for reviewers: what changed and why it matters, not which file moved.
