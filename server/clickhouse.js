// Minimal ClickHouse client over the HTTP interface (no dependencies).
// - Typed query parameters ({name:Type}) are sent as param_<name>, so user input is never spliced into SQL.
// - Results use FORMAT JSON, which also returns timing / rows read / bytes read statistics.
// - On a user that is not already read-only, every query gets read-only + resource-limit settings.
import { config } from "./config.js";

const cache = new Map(); // key -> { expires, value }
const MAX_CACHE_ENTRIES = 500;
let guardSettings = null; // resolved on first use

export class ClickHouseError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/** Encodes a JS value in ClickHouse's "escaped" parameter format. */
export function encodeParam(value) {
  if (Array.isArray(value)) {
    return "[" + value.map((v) => (typeof v === "number" ? String(v) : `'${escapeQuoted(String(v))}'`)).join(",") + "]";
  }
  if (value instanceof Date) return value.toISOString().slice(0, 19).replace("T", " ");
  return String(value).replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\t/g, "\\t").replace(/\r/g, "\\r");
}

function escapeQuoted(s) {
  return s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function rawQuery(sql, params = {}, settings = {}) {
  const url = new URL(config.clickhouse.url + "/");
  url.searchParams.set("database", config.clickhouse.database);
  url.searchParams.set("default_format", "JSON");
  url.searchParams.set("output_format_json_quote_64bit_integers", "0");
  for (const [k, v] of Object.entries(settings)) url.searchParams.set(k, String(v));
  for (const [k, v] of Object.entries(params)) url.searchParams.set(`param_${k}`, encodeParam(v));

  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "X-ClickHouse-User": config.clickhouse.user,
        "X-ClickHouse-Key": config.clickhouse.password,
        "Content-Type": "text/plain; charset=utf-8",
      },
      body: sql,
      signal: AbortSignal.timeout(config.clickhouse.timeoutMs),
    });
  } catch (err) {
    const reason = err.name === "TimeoutError" ? `timed out after ${config.clickhouse.timeoutMs} ms` : err.message;
    throw new ClickHouseError(`Could not reach ClickHouse (${reason}).`, "UNREACHABLE");
  }

  const text = await res.text();
  if (!res.ok)
    throw new ClickHouseError(cleanError(text), res.headers.get("x-clickhouse-exception-code") || String(res.status));
  try {
    return JSON.parse(text);
  } catch {
    throw new ClickHouseError(
      "ClickHouse returned a response that is not JSON. Remove any FORMAT clause from the query.",
      "BAD_FORMAT"
    );
  }
}

/** Turns "Code: 47. DB::Exception: Unknown identifier ... (UNKNOWN_IDENTIFIER) (version ...)" into a readable message. */
export function cleanError(text) {
  const m = text.match(/DB::Exception:\s*([\s\S]*?)(?:\s*\(version [^()]*(?:\([^()]*\))?[^()]*\))?\s*$/);
  return (m ? m[1] : text).trim().slice(0, 1500);
}

async function resolveGuardSettings() {
  if (guardSettings) return guardSettings;
  try {
    const r = await rawQuery("SELECT toUInt8(getSetting('readonly')) AS ro");
    const ro = r.data?.[0]?.ro ?? 0;
    // A read-only user (like the public playground) may not change settings: its server-side profile already limits it.
    guardSettings =
      ro > 0 ? {} : { readonly: 2, max_execution_time: 20, max_result_rows: 10000, result_overflow_mode: "break" };
  } catch {
    guardSettings = {};
  }
  return guardSettings;
}

/**
 * Runs a SELECT and returns { data, meta, rows, statistics, cached }.
 * @param {string} sql
 * @param {Record<string, unknown>} params
 * @param {{ cache?: boolean }} opts
 */
export async function query(sql, params = {}, { cache: useCache = true } = {}) {
  const key = sql + "\u0000" + JSON.stringify(params);
  const hit = useCache && cache.get(key);
  if (hit && hit.expires > Date.now()) return { ...hit.value, cached: true };

  const settings = await resolveGuardSettings();
  const r = await rawQuery(sql, params, settings);
  const value = { data: r.data, meta: r.meta, rows: r.rows, statistics: r.statistics };

  if (useCache) {
    if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
    cache.set(key, { expires: Date.now() + config.cacheTtlMs, value });
  }
  return { ...value, cached: false };
}

/** Clears the response cache and the resolved guard settings (used by tests). */
export function resetClickHouseState() {
  cache.clear();
  guardSettings = null;
}

export async function ping() {
  const t0 = Date.now();
  await rawQuery("SELECT 1");
  return Date.now() - t0;
}
