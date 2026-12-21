# 0002. Build the web app without a front-end framework or build step

Date: 2026-12-22. Status: Accepted.

## Context

The web app has seven views, a command palette and charts. A framework would add a build step, a dependency tree to maintain and a larger bundle. The views are mostly "fetch, then render a table or chart".

## Decision

Write the app as native ES modules served as-is: a hash router in `web/js/app.js`, string templates for markup with every value passed through `esc()`, ECharts for charts, IBM Plex fonts served from the same origin. Logic that can be pure (escaping, formatting, Markdown, chart planning) lives in modules with no DOM access so it can be unit-tested in Node.

## Consequences

- No build step: what is in `web/` is what runs. Fast to start, easy to audit.
- A strict Content Security Policy is possible because there are no inline scripts and no third-party origins for code or fonts.
- Escaping discipline matters: every interpolated value must go through `esc()` or a helper that does. Unit tests cover the helpers; browser tests fail on script errors.
- If the app grows past roughly fifteen views or needs complex client state, revisit with a new ADR.
