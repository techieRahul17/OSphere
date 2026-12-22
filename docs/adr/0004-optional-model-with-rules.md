# 0004. The assistant model is optional; rules answer when it is absent or fails

Date: 2026-12-22. Status: Accepted.

## Context

Natural-language questions and written summaries are useful, but a model may be unconfigured (local development, CI, self-hosters without a key), rate limited, unavailable, or may decline a request. The product must not break in any of those cases.

## Decision

`server/ai/index.js` calls the model only when credentials are configured and `OSPHERE_AI` is not `off`. It requests structured output for SQL and enables server-side fallbacks. Any failure (refusal, empty answer, API error) falls back to `server/ai/rules.js` and `server/ai/brief.js`, which write queries for common questions and summaries from the metrics. Rejected credentials disable model calls until restart. Responses carry `mode` (`model` or `rules`) and, after a failure, a `notice`.

All generated SQL, from the model or the rules, passes the same SQL guard and read-only settings, and the interface always shows it.

## Consequences

- Every assistant feature works offline and in tests; the rules are covered by unit tests and run against the real schema nightly.
- Users can always see how an answer was produced.
- The rules cover common questions only; less common questions get the closest supported query. Model accuracy is measured by an evaluation suite from version 0.4.
