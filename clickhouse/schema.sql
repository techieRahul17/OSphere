-- OSphere: self-hosted ClickHouse schema.
--
-- The prototype runs as-is against ClickHouse's public playground (play.clickhouse.com, user "play"),
-- which already hosts the full `github_events` table. Use this file only when you run your own cluster.
-- The raw table matches the playground's column layout, so every query in server/queries.js works on both.
-- Run statements one at a time, or with: clickhouse-client --multiquery < clickhouse/schema.sql

CREATE DATABASE IF NOT EXISTS osphere;

-- 1. Raw events (one row per GitHub event, sourced from GH Archive)
CREATE TABLE IF NOT EXISTS osphere.github_events
(
    file_time            DateTime,
    event_type           Enum8('CommitCommentEvent' = 1, 'CreateEvent' = 2, 'DeleteEvent' = 3, 'ForkEvent' = 4,
                               'GollumEvent' = 5, 'IssueCommentEvent' = 6, 'IssuesEvent' = 7, 'MemberEvent' = 8,
                               'PublicEvent' = 9, 'PullRequestEvent' = 10, 'PullRequestReviewCommentEvent' = 11,
                               'PushEvent' = 12, 'ReleaseEvent' = 13, 'SponsorshipEvent' = 14, 'WatchEvent' = 15,
                               'GistEvent' = 16, 'FollowEvent' = 17, 'DownloadEvent' = 18, 'PullRequestReviewEvent' = 19,
                               'ForkApplyEvent' = 20, 'Event' = 21, 'TeamAddEvent' = 22, 'DiscussionEvent' = 23),
    actor_login          LowCardinality(String),
    repo_name            LowCardinality(String),
    created_at           DateTime,
    updated_at           DateTime,
    action               Enum8('none' = 0, 'created' = 1, 'added' = 2, 'edited' = 3, 'deleted' = 4, 'opened' = 5,
                               'closed' = 6, 'reopened' = 7, 'assigned' = 8, 'unassigned' = 9, 'labeled' = 10,
                               'unlabeled' = 11, 'review_requested' = 12, 'review_request_removed' = 13,
                               'synchronize' = 14, 'started' = 15, 'published' = 16, 'update' = 17, 'create' = 18,
                               'fork' = 19, 'merged' = 20, 'forked' = 21, 'updated' = 22, 'dismissed' = 23),
    number               UInt32,
    title                String,
    labels               Array(LowCardinality(String)),
    state                Enum8('none' = 0, 'open' = 1, 'closed' = 2),
    comments             UInt32,
    author_association   Enum8('NONE' = 0, 'CONTRIBUTOR' = 1, 'OWNER' = 2, 'COLLABORATOR' = 3, 'MEMBER' = 4, 'MANNEQUIN' = 5),
    closed_at            DateTime,
    merged_at            DateTime,
    merged               UInt8,
    merged_by            LowCardinality(String),
    review_comments      UInt32,
    commits              UInt32,
    additions            UInt32,
    deletions            UInt32,
    changed_files        UInt32,
    push_size            UInt32,
    push_distinct_size   UInt32,
    release_tag_name     String,
    review_state         Enum8('none' = 0, 'approved' = 1, 'changes_requested' = 2, 'commented' = 3, 'dismissed' = 4, 'pending' = 5)
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(created_at)
ORDER BY (event_type, repo_name, created_at)
SETTINGS index_granularity = 8192;

-- Speeds up developer-centric lookups (WHERE actor_login = ...)
ALTER TABLE osphere.github_events
    ADD PROJECTION IF NOT EXISTS by_actor (SELECT * ORDER BY actor_login, created_at);

-- Load history, one row per state change of an archive hour (written by ingest/loader.js).
-- The latest status per hour is argMax(status, at): "started" means a load was interrupted and will be redone.
CREATE TABLE IF NOT EXISTS osphere.ingest_log
(
    hour     DateTime,
    status   Enum8('started' = 1, 'done' = 2),
    rows     UInt64,
    skipped  UInt64,
    at       DateTime64(3),
    source   String
)
ENGINE = MergeTree
ORDER BY (hour, at);

-- 2. Daily per-repo rollup (powers trending, star history and compare in milliseconds).
-- Materialized views see inserts, not deletes. Rollup rows therefore keep the archive hour they came from, so the
-- loader can remove an hour from the raw table and the rollups before loading it again. Always read with sum().
CREATE TABLE IF NOT EXISTS osphere.repo_daily
(
    day           Date,
    file_time     DateTime,
    repo_name     LowCardinality(String),
    stars         UInt64,
    forks         UInt64,
    prs_opened    UInt64,
    prs_merged    UInt64,
    issues_opened UInt64,
    issues_closed UInt64,
    pushes        UInt64
)
ENGINE = SummingMergeTree
PARTITION BY toYYYYMM(day)
ORDER BY (repo_name, day, file_time);

CREATE MATERIALIZED VIEW IF NOT EXISTS osphere.repo_daily_mv TO osphere.repo_daily AS
SELECT
    toDate(created_at)                                                    AS day,
    file_time,
    repo_name,
    countIf(event_type = 'WatchEvent')                                    AS stars,
    countIf(event_type = 'ForkEvent')                                     AS forks,
    countIf(event_type = 'PullRequestEvent' AND action = 'opened')        AS prs_opened,
    countIf(event_type = 'PullRequestEvent' AND (action = 'merged' OR (action = 'closed' AND (merged = 1 OR merged_at > toDateTime(86400))))) AS prs_merged,
    countIf(event_type = 'IssuesEvent' AND action = 'opened')             AS issues_opened,
    countIf(event_type = 'IssuesEvent' AND action = 'closed')             AS issues_closed,
    countIf(event_type = 'PushEvent')                                     AS pushes
FROM osphere.github_events
GROUP BY day, file_time, repo_name;

-- 3. Daily per-developer rollup (powers developer profiles)
CREATE TABLE IF NOT EXISTS osphere.actor_daily
(
    day         Date,
    file_time   DateTime,
    actor_login LowCardinality(String),
    repo_name   LowCardinality(String),
    events      UInt64,
    prs_opened  UInt64,
    pushes      UInt64
)
ENGINE = SummingMergeTree
PARTITION BY toYYYYMM(day)
ORDER BY (actor_login, day, repo_name, file_time);

CREATE MATERIALIZED VIEW IF NOT EXISTS osphere.actor_daily_mv TO osphere.actor_daily AS
SELECT
    toDate(created_at)                                             AS day,
    file_time,
    actor_login,
    repo_name,
    count()                                                        AS events,
    countIf(event_type = 'PullRequestEvent' AND action = 'opened') AS prs_opened,
    countIf(event_type = 'PushEvent')                              AS pushes
FROM osphere.github_events
GROUP BY day, file_time, actor_login, repo_name;

-- 4. Loader role: appends events and its own log, and removes the rows of an interrupted hour.
CREATE ROLE IF NOT EXISTS osphere_loader;
GRANT SELECT, INSERT, ALTER DELETE ON osphere.github_events TO osphere_loader;
GRANT SELECT, INSERT, ALTER DELETE ON osphere.repo_daily TO osphere_loader;
GRANT SELECT, INSERT, ALTER DELETE ON osphere.actor_daily TO osphere_loader;
GRANT SELECT, INSERT ON osphere.ingest_log TO osphere_loader;

-- 5. Read-only role for the OSphere API and the AI SQL playground
CREATE ROLE IF NOT EXISTS osphere_reader;
GRANT SELECT ON osphere.* TO osphere_reader;
CREATE SETTINGS PROFILE IF NOT EXISTS osphere_reader_profile
    SETTINGS readonly = 2, max_execution_time = 20, max_result_rows = 10000, result_overflow_mode = 'break',
             max_memory_usage = 4000000000
    TO osphere_reader;
