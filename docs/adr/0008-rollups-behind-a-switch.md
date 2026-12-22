# 0008. Read from rollups behind a switch, with raw data as the reference

Date: 2026-12-22. Status: Accepted.

## Context

Trending, compare and star history scan the raw events. On an owned cluster the daily rollups can answer them from far fewer rows, but the public playground has no rollups, and OSphere must keep working there without setup. Rollups also hold event counts, while Trending ranks repositories by unique accounts.

## Decision

- `OSPHERE_ROLLUPS` (default `off`) switches the four endpoints that can use `repo_daily`: trending, compare, star history and monthly flow. The raw query stays next to the rollup query as its definition.
- Trending takes its 500 candidates with the most star events from the rollup, then counts unique accounts for those in the raw table. The published metric does not change.
- Contributor counts stay on the raw table.
- CI runs both variants on a real ClickHouse and requires equal answers.

Alternatives considered: storing `uniqState` in the rollup (makes every row larger and every insert slower for one ranking); ranking by star events (changes a published number); choosing the source by probing for the table (a missing grant would silently change performance).

## Consequences

- Cutover and rollback are a configuration change and a restart.
- Each of these four queries exists twice and must change together; the equality test catches a mismatch.
- Windows from rollups are bounded by archive hour. With a data end within an hour, the first hour counts in full.
