# 0005. Versions in three phases, released as pre-release tags from `develop`

Date: 2026-12-22. Status: Accepted.

## Context

The roadmap is organised into themed versions (0.2 Data platform, 0.3 Repository intelligence, ...). Each is too large to ship at once, and people want to test work in progress. The project also uses coding agents, so the process must be explicit and checkable by CI.

## Decision

- Semantic Versioning. Each minor version is built in three phases; finishing a phase is tagged `vX.Y.0-alpha.N`, `-beta.N` and `-rc.N` on `develop`. The final `vX.Y.0` is tagged on `main` after a `release/vX.Y` branch.
- Branches: `main` (released), `develop` (integration), short-lived `feature/*`, `fix/*` and similar into `develop`, `release/*` and `hotfix/*` into `main`.
- Conventional Commits for pull request titles (enforced), squash merges into `develop`, merge commits into `main`.
- Tags trigger the release workflow: GitHub Release with notes from `CHANGELOG.md`, and a container image. Pre-releases never move `latest`.

## Consequences

- Every phase produces something installable, and SemVer orders the tags correctly.
- The process has more branches than trunk-based development. That is accepted in exchange for a stable `main` and clear phase boundaries; it can be simplified after 1.0.
- Full instructions: [release-process.md](../release-process.md).
