// Central configuration. Values come from the environment or an optional .env file in the project root.
import { readFileSync } from "node:fs";

try {
  process.loadEnvFile(); // silently skipped when no .env exists
} catch {
  /* no .env file */
}

const env = process.env;
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

const int = (value, fallback) => {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
const flag = (value, fallback) => (value === undefined || value === "" ? fallback : !/^(0|false|off|no)$/i.test(value));

export const config = Object.freeze({
  version: pkg.version,
  port: int(env.PORT, 4317),
  host: env.HOST || "0.0.0.0",

  clickhouse: Object.freeze({
    // Default: ClickHouse's free public playground, which hosts the full GitHub events dataset.
    url: (env.CLICKHOUSE_URL || "https://play.clickhouse.com").replace(/\/+$/, ""),
    user: env.CLICKHOUSE_USER || "play",
    password: env.CLICKHOUSE_PASSWORD || "",
    database: env.CLICKHOUSE_DATABASE || "default",
    timeoutMs: int(env.CLICKHOUSE_TIMEOUT_MS, 30000),
  }),

  // Read trending, compare, star history and monthly flow from the daily rollups in clickhouse/schema.sql.
  // Only for an owned cluster: the public playground has the raw table alone.
  rollups: flag(env.OSPHERE_ROLLUPS, false),

  // The analytics "now". The public playground's coverage drops sharply from March 2026 onward,
  // so by default every "last N days" window ends at 2026-03-01 00:00:00 UTC.
  // Set OSPHERE_DATA_END=auto to follow max(created_at) on a fully ingested cluster.
  dataEnd: env.OSPHERE_DATA_END || "2026-03-01 00:00:00",

  ai: Object.freeze({
    enabled: flag(env.OSPHERE_AI, true),
    model: env.OSPHERE_AI_MODEL || "claude-opus-5-5",
    effort: env.OSPHERE_AI_EFFORT || "medium",
  }),

  // Repository facts and current totals (server/github.js). Works without a token at 60 requests an hour.
  github: Object.freeze({
    enabled: flag(env.OSPHERE_GITHUB, true),
    url: (env.OSPHERE_GITHUB_URL || "https://api.github.com").replace(/\/+$/, ""),
    token: env.OSPHERE_GITHUB_TOKEN || "",
  }),

  rateLimit: Object.freeze({
    askPerMinute: int(env.OSPHERE_RATE_ASK, 20),
    sqlPerMinute: int(env.OSPHERE_RATE_SQL, 60),
  }),

  trustProxy: flag(env.OSPHERE_TRUST_PROXY, false),
  logRequests: flag(env.OSPHERE_LOG_REQUESTS, true),
  cacheTtlMs: int(env.OSPHERE_CACHE_TTL_MS, 10 * 60 * 1000),
});
