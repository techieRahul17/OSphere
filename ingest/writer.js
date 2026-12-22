// A small ClickHouse HTTP client for the loader. Unlike server/clickhouse.js it writes, so it needs a user with
// INSERT on github_events and ingest_log and ALTER DELETE on github_events (see clickhouse/schema.sql).
import { encodeParam, cleanError } from "../server/clickhouse.js";

export class WriterError extends Error {}

/**
 * @param {{ url: string, user: string, password?: string, database: string, timeoutMs?: number }} options
 */
export function createWriter({ url, user, password = "", database, timeoutMs = 120_000 }) {
  /**
   * Runs one statement. With `body`, the statement goes in the URL and the body carries the data.
   * @returns {Promise<string>} the response text
   */
  async function exec(sql, { params = {}, body, settings = {} } = {}) {
    const target = new URL(url);
    target.searchParams.set("database", database);
    for (const [k, v] of Object.entries(settings)) target.searchParams.set(k, String(v));
    for (const [k, v] of Object.entries(params)) target.searchParams.set(`param_${k}`, encodeParam(v));
    if (body !== undefined) target.searchParams.set("query", sql);

    let res;
    try {
      res = await fetch(target, {
        method: "POST",
        headers: { "X-ClickHouse-User": user, "X-ClickHouse-Key": password },
        body: body !== undefined ? body : sql,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new WriterError(
        `ClickHouse at ${target.origin} is not reachable (${err.cause?.code || err.cause?.errors?.[0]?.code || err.cause?.message || err.message})`
      );
    }
    const text = await res.text();
    if (!res.ok) throw new WriterError(cleanError(text) || `ClickHouse answered ${res.status}.`);
    return text;
  }

  async function select(sql, params = {}) {
    const text = await exec(`${sql} FORMAT JSON`, { params, settings: { output_format_json_quote_64bit_integers: 0 } });
    return JSON.parse(text).data;
  }

  /** Inserts rows as JSONEachRow. */
  async function insert(table, rows, settings = {}) {
    if (!rows.length) return;
    const body = rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
    await exec(`INSERT INTO ${table} FORMAT JSONEachRow`, { body, settings });
  }

  return { exec, select, insert };
}
