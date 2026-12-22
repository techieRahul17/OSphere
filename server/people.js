// Who counts as a person in rankings and contributor counts. Shared by the catalog and the assistant.

/** True for accounts that are people, as far as the name tells. Copilot reviews and opens pull requests without a "[bot]" suffix. */
export const isPerson = (column = "actor_login") =>
  `${column} NOT LIKE '%[bot]' AND ${column} NOT ILIKE '%-bot' AND ${column} NOT IN ('robot-clickhouse', 'dependabot', 'renovate', 'Copilot')`;
