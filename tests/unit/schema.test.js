import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COLUMNS } from "../../web/js/schema.js";

test("every column offered on the SQL page exists in the events table with that type", () => {
  const sql = readFileSync(new URL("../../clickhouse/schema.sql", import.meta.url), "utf8");
  const table = sql.slice(sql.indexOf("osphere.github_events"), sql.indexOf("ENGINE = MergeTree"));
  for (const [name, type] of COLUMNS) {
    const line = table.match(new RegExp(`^\\s+${name}\\s+(.+)$`, "m"));
    assert.ok(line, `${name} is not a column`);
    assert.ok(line[1].includes(type), `${name} is ${line[1]}, not ${type}`);
  }
});
