# 0010. Release 0.3 before the data platform is proven

- Status: accepted
- Date: 2026-12-23

## Context

What remains of version 0.2 needs a production ClickHouse cluster, which does not exist yet. Version 0.3 is complete and runs on the public dataset.

## Decision

The project owner decided on 23 December 2026 to release 0.3.0 first and to move the remaining checks to a later version. They went to 0.5, phase 1, because breakout detection is the first feature that needs complete, recent data. Version 0.2 gets no final release and leaves the version list.

The owner also asked for the release on the day of its candidate, without the week that the release process normally asks for.

## Consequences

- 0.3.0 contains the loader, rollups and coverage monitor. They are tested on a real server in CI, not proven in production, and off by default. The changelog says so.
- The exit criteria of 0.2 stay the same and now block 0.5.
- Analytics windows keep ending at 2026-03-01 until the cluster is in production.
