# Loading GH Archive

The loader fills your own ClickHouse cluster with GitHub events from [GH Archive](https://www.gharchive.org), one archive hour at a time. It shipped with version 0.3.0 and is tested on a real ClickHouse in CI; running it in production is planned for version 0.5. The public deployment keeps reading the ClickHouse playground until the cutover in phase 2.

## How it works

```
data.gharchive.org/2026-02-10-15.json.gz
        |  streamed, gunzipped, split on newlines          ingest/source.js
        v
   one event per line  -->  one github_events row          ingest/transform.js
        |  batches of 50,000 rows, JSONEachRow
        v
   ClickHouse: osphere.github_events                       ingest/writer.js
   ClickHouse: osphere.ingest_log  (started, then done)    ingest/loader.js
```

Each hour is loaded exactly once:

1. If the hour's latest status in `ingest_log` is `done`, it is skipped (unless you replay it).
2. The archive file is opened. If GH Archive has not published it yet, nothing is written and the hour stays a gap.
3. If an earlier attempt left the hour `started`, or you are replaying it, the hour's rows are deleted first, from `github_events` and from both daily rollups (`file_time` identifies them in all three). Materialized views do not see deletes, so without this a reloaded hour would be counted twice in the rollups.
4. A `started` row is logged, the events are inserted, and a `done` row is logged with the row counts.

A run that dies at any point leaves the hour `started`, and the next run redoes it. A range stops at the first hour that keeps failing after three retries, so a `done` hour never sits after an unexplained hole.

The transform handles both payload generations: the full objects recorded until October 2025 and the trimmed ones after (see [data-notes.md](data-notes.md)). It was checked against the playground's table for one hour of each generation: 240,001 of 240,001 events for 2024-06-03 09:00, and every event type equal for 2026-02-10 15:00.

## Set up a cluster

1. Create the schema: `clickhouse-client --multiquery < clickhouse/schema.sql`. This creates `osphere.github_events`, `osphere.ingest_log`, the daily rollups and two roles.
2. Create a loader user and grant it the role:

   ```sql
   CREATE USER loader IDENTIFIED WITH sha256_password BY '...';
   GRANT osphere_loader TO loader;
   SET DEFAULT ROLE osphere_loader TO loader;
   ```

3. Configure the loader (in `.env` or the environment):

   | Variable                  | Default                      | Purpose                               |
   | ------------------------- | ---------------------------- | ------------------------------------- |
   | `OSPHERE_INGEST_URL`      | required                     | ClickHouse HTTP endpoint              |
   | `OSPHERE_INGEST_USER`     | `default`                    | User with the `osphere_loader` role   |
   | `OSPHERE_INGEST_PASSWORD` | empty                        | Its password                          |
   | `OSPHERE_INGEST_DATABASE` | `osphere`                    | Database from `clickhouse/schema.sql` |
   | `GHARCHIVE_URL`           | `https://data.gharchive.org` | Archive mirror                        |

## Commands

```
npm run ingest -- load --from 2026-02-01 --to 2026-03-01      load a range (UTC, end excluded)
npm run ingest -- load --from 2026-02-10T15 --to 2026-02-10T16 --replay
npm run ingest -- latest                                      every hour after the newest loaded one
npm run ingest -- latest --since 2026-01-01                   first run: start from this date
npm run ingest -- gaps --from 2026-01-01 --to 2026-03-01      list hours that are not loaded
npm run ingest -- coverage --day 2026-02-28                   compare a day with the 28 days before it
```

Output is one JSON object per line, ready for a log collector. Exit codes: `0` success, `1` a load failed, gaps were found or coverage dropped, `2` bad usage or configuration. The same commands run in the container image: `docker run --env-file .env ghcr.io/techierahul17/osphere node scripts/ingest.js latest`.

## Run it every hour

GH Archive publishes each hour a few minutes after it ends. Run `latest` every hour at about 15 minutes past, and `gaps` (over the last 30 days) and `coverage` (yesterday) once a day:

```
15 * * * *  node scripts/ingest.js latest
30 6 * * *  node scripts/ingest.js gaps --from "$(date -u -d '30 days ago' +%F)" --to "$(date -u +%F)"
40 6 * * *  node scripts/ingest.js coverage
```

`.github/workflows/ingest.yml` does the same from GitHub Actions when the repository variable `OSPHERE_INGEST_ENABLED` is `true` and the secrets `OSPHERE_INGEST_URL`, `OSPHERE_INGEST_USER` and `OSPHERE_INGEST_PASSWORD` are set.

## Coverage monitor

`gaps` finds hours that were not loaded. `coverage` finds hours that loaded but hold too little, which is how GitHub's feed has failed before. It compares each event type's count for one day (yesterday by default) with the median of the 28 days before it, and reports every type below half of that median. Types with fewer than 500 events a day are not judged. With fewer than 14 earlier days the status is `unknown` and the exit code is `0`.

On the public dataset it reports 10 October 2025, when the feed all but stopped, and passes 20 February 2026. It does not see a slow decline: after 28 days the lower level is the new baseline. The weekly chart on the Data page shows those.

The daily workflow opens an issue labelled `coverage-drop`, or adds a comment if one is already open.

## Throughput

One hour of 2026 data is about 38 MB compressed and 118,000 events; streaming and transforming it takes about 5 seconds on a laptop. A 2024 hour has about 240,000 events and takes about 17 seconds. Insert time depends on the cluster. A full backfill since 2011 is about 135,000 hours; run several `load` commands over separate ranges in parallel.

## Replaying and repairing

- **A gap** (hour missing from `gaps`): run `load` for that range. Hours GH Archive never published stay gaps; record them in [data-notes.md](data-notes.md).
- **Wrong data in an hour** (for example after a transform fix): `load --replay` over the affected range deletes and reloads it.
- **A stuck `started` hour**: the next run of `latest` or `load` repairs it automatically.
