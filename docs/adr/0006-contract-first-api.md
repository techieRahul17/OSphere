# 0006. The API contract is an OpenAPI document with closed schemas, enforced by tests

Date: 2026-12-22. Status: Accepted.

## Context

The web app is the first API client; version 0.7 opens the API to others. Without enforcement, documentation drifts from behaviour, and field changes break clients silently.

## Decision

`contracts/openapi.json` (OpenAPI 3.1) describes every endpoint. Response schemas set `additionalProperties: false`. `tests/contract/openapi.test.js` checks that the server's route list and the document match exactly, and validates real responses, both success and error, against the schema for their status code. The document's version equals the package version.

## Consequences

- Adding, removing or renaming a field fails the build until the contract is updated, which makes API changes deliberate and visible in review.
- Contributors must touch two files for an API change. That cost is intended.
- The contract can generate client libraries and reference documentation later without extra work.
