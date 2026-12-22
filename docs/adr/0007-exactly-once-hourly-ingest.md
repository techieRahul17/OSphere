# 0007. Load GH Archive hour by hour, tracked in a load log

Date: 2026-12-22. Status: Accepted.

## Context

Version 0.2 replaces the public ClickHouse playground with an owned cluster, so OSphere needs its own copy of GH Archive and must know which hours it has. Loads fail halfway (network, memory, restarts), GH Archive publishes each hour with a delay and occasionally not at all, and a transform fix means reloading history. Duplicate or missing hours silently change every count.

## Decision

- The unit of loading is one archive hour. Every row carries its hour in `file_time`.
- `osphere.ingest_log` records each hour's state changes (`started`, `done`). The latest state decides what happens next: `done` hours are skipped; `started` hours had a failed attempt and are deleted (`ALTER TABLE ... DELETE WHERE file_time = ...`, synchronous) before loading again. The daily rollups carry `file_time` too and are cleared in the same step, because materialized views do not see deletes.
- Unpublished hours write nothing, so "gaps" are simply hours in a range that are not `done`.
- A range stops at the first hour that keeps failing, so the log never shows a done hour after an unexplained hole.
- The loader is a plain Node.js script with no dependencies, shipped in the same image as the server, and runnable from cron, systemd or GitHub Actions.

Alternatives considered: ClickHouse insert deduplication tokens (they deduplicate identical retries but cannot repair a partially inserted hour or a replay with changed rows); a `ReplacingMergeTree` keyed by event ID (correct after merges but double-counts until then, and GH Archive IDs are missing for the oldest years); an external orchestrator (more to run than the problem needs).

## Consequences

- Loads are safe to retry and to run on a schedule without coordination, as long as two runs do not load the same hour at the same time.
- Repairing an interrupted hour costs a mutation, which rewrites the parts of one monthly partition. It only happens after a failure or an explicit replay.
- Coverage is measurable: the daily `gaps` run is the basis for the coverage alerts planned in phase 2.
