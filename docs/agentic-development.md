# Agentic development

OSphere is built by people working with coding agents (Claude Code and similar tools). Agents write code, tests and documentation on branches; people decide what gets built and what gets merged. This page describes how that works so the result is indistinguishable in quality from work done entirely by hand.

## Roles

| Who                       | Does                                                                                                                                                                     | Does not                                                                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Maintainer** (a person) | Writes or approves issues with acceptance criteria, reviews every pull request, merges, tags releases. Is the commit author of record for work they direct.              | Merge without green checks.                                                                                                                            |
| **Agent**                 | Implements one issue per branch: code, tests, docs, changelog line. Runs `npm run check` before asking for review. Explains trade-offs and anything it could not verify. | Push to `main` or `develop`, tag releases, change branch protection, merge, edit workflow permissions or secrets, add dependencies without saying why. |
| **CI**                    | Enforces the gates in [release-process.md](release-process.md).                                                                                                          |                                                                                                                                                        |

## The loop

1. **Issue.** Every task starts as an issue using the feature or bug template. Acceptance criteria are written as checkable statements ("`GET /api/repo/{owner}/{name}/lifecycle` returns median and p90 time to merge per month"). Link the requirement (`FR-15`) or feature name.
2. **Brief the agent.** Point it at the issue. The agent reads [AGENTS.md](../AGENTS.md) first; that file is the contract for how to work in this repository.
3. **Branch.** The agent creates `feature/<issue>-<slug>` from `develop`.
4. **Plan, then build.** For anything larger than a small fix the agent states its plan (files, endpoints, tests) before writing code, so a person can redirect early.
5. **Verify.** `npm run check` must pass locally. For UI changes the agent also runs the app and looks at the result, and runs `npm run test:e2e`.
6. **Pull request.** Title in Conventional Commits form; the template is filled in, including "what I could not verify". Commits carry a `Co-Authored-By` trailer naming the agent.
7. **Review.** A maintainer reviews like any other change. Code owners are requested automatically.
8. **Merge.** Squash-merge into `develop` once checks are green.

## Guardrails that make this safe

- **Tests are the specification.** Contract tests catch API drift, security tests catch SQL built from input, browser tests catch CSP violations and broken journeys. An agent cannot get a change merged that breaks them.
- **Single sources of truth.** Features and releases live in `web/js/features.js`; the API in `contracts/openapi.json`. Generated files are checked in CI (`npm run docs:check`), so there is nothing to forget to update.
- **Small pull requests.** One issue per branch keeps review meaningful.
- **No secrets in the repository.** Agents read configuration from the environment; `.env` is ignored.
- **Assistant changes are measured.** From version 0.4, any change to prompts or model settings must run the evaluation suite and report the score in the pull request.

## Working with more than one agent

Independent issues can run in parallel on separate branches. Two agents never edit the same files at the same time; split work by module (for example one agent on `server/queries.js` and the contract, another on the page in `web/js/app.js`) and merge the API side first.

## Attribution

The maintainer who directs and accepts a change is its author. Agents are credited in a trailer:

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```

This keeps `git log` and blame honest about who is accountable while recording how the work was done.
