# 0003. Measure every window from a configurable data end, not the clock

Date: 2026-12-22. Status: Accepted.

## Context

The public `github_events` table has full coverage up to February 2026. From March 2026 monthly star events fall from about 3 million to under 100,000, and total volume drops again from September 2026. Windows such as "last 7 days" measured from `now()` would show a collapse of open-source activity that did not happen.

## Decision

Every query takes an `end` parameter from `OSPHERE_DATA_END` (default `2026-03-01 00:00:00`). Windows are `[end - N days, end)`. Setting `OSPHERE_DATA_END=auto` uses the newest event and is intended for an owned, fully ingested cluster. The model's system prompt states the data end and forbids `now()`.

## Consequences

- Numbers are trustworthy, and the interface says which period they cover ("Data through 28 Feb 2026").
- The product does not show the latest days while it runs on the public playground. Version 0.2 (owned ingest with coverage monitoring) removes that limit.
- The nightly live test checks that the window still has full coverage, so a further change in the public data is noticed.
