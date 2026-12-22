# Assistant accuracy

`npm run eval` asks the assistant 200 questions and compares the results with hand-written reference queries. It compares result rows, not SQL text, so any correct query counts.

## Scores

| Assistant                 | Main set (142)   | Held-out set (58) | Measured   |
| ------------------------- | ---------------- | ----------------- | ---------- |
| Built-in rules before 0.4 | 12.7%            | 3.4%              | 2026-12-23 |
| Built-in rules, 0.4       | 97.9%            | 75.9%             | 2026-12-23 |
| Model                     | Not measured yet | Not measured yet  |            |

**Read the held-out score.** The rules were developed against the main set, so its score says little about new questions. The held-out questions use other wordings and were scored without looking at the failures. Both sets come from the same author, so real questions may do worse.

The model has not been measured because that needs an API key and is billed per question. Version 0.4 needs at least 90% from it (FEATURE_MAP.md).

## Running it

| Command                                     | What it does                                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------------ |
| `npm run eval`                              | Scores the built-in rules on seeded data. Takes a few seconds and costs nothing.     |
| `npm run eval -- --assistant model`         | Scores the configured model: 200 billed requests, plus one for each corrected query. |
| `npm run eval -- --set main --failures`     | Shows what went wrong.                                                               |
| `npm run eval -- --data source --only repo` | Uses the real dataset. Keep it to a few groups on the public server.                 |

Queries run on the server in `CLICKHOUSE_URL`. **Seeded data** is 400,000 events that ClickHouse computes for each query (`eval/seed.js`), so no table is written and the results never change. Every event type ranks repositories differently, and merges use all three forms of the real data, so a wrong event type or merge rule gives a wrong result.

## What counts as right

| Kind      | Right when                                                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `scalar`  | One row, with the reference number. Distinct counts may differ by 3%, because `uniq` is approximate.                         |
| `rank`    | The same values in the same order. Ties may swap. "Top 10" must give 10 rows.                                                |
| `set`     | The same value for every label, in any order. Empty periods may be left out.                                                 |
| `decline` | The answer says that the data does not hold this. A pattern checks the wording, so read these by hand after a prompt change. |

Some phrases have two fair readings: "last month" is the last 30 days or the calendar month. `accept` lists the second reading.

## The gate

CI scores the rules on every change and fails below 97% on the main set or 75% on the held-out set. Raise the limits when the scores rise. Do not lower them to make a change pass.

CI does not score the model. After changing the prompt, the model or its effort, run the model evaluation and record the score above.

## Adding questions

1. Take them from real use where you can: wrong answers are the best source.
2. Write the reference query from `eval/definitions.js`, before looking at what the assistant answers.
3. Do not read `eval/held-out.js` while changing rules or the prompt. Once its failures have been used to fix something, move those questions to the main set and write new ones.
