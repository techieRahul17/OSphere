# 0001. Talk to ClickHouse over its HTTP interface with typed parameters

Date: 2026-12-22. Status: Accepted.

## Context

OSphere reads from ClickHouse: today the public playground, from version 0.2 an owned cluster. The options are a native-protocol driver, the official JavaScript client, or the HTTP interface directly with `fetch`. Every query includes user input (repository names, logins, search text, day ranges).

## Decision

Use the HTTP interface directly from `server/clickhouse.js`, with no driver. All catalog queries use ClickHouse query parameters: placeholders such as `{repo:String}` in the SQL, values sent separately as `param_repo`. Results use `FORMAT JSON` with 64-bit integers unquoted, which also returns execution statistics.

## Consequences

- User input never becomes SQL text, which removes SQL injection by construction rather than by escaping. A security test asserts it.
- No dependency to track; the client is about 100 lines and fully tested against a mock.
- We implement parameter encoding ourselves (`encodeParam`), so it has dedicated unit tests.
- Free-form SQL cannot use parameters; it goes through the SQL guard and read-only settings instead (see architecture.md, security layers).
