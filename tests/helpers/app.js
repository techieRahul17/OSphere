// Starts the OSphere app against the mock ClickHouse on random ports.
// Configuration is read once at import time, so the environment is set before server/app.js is imported.
// node --test runs every test file in its own process, so each file gets a fresh configuration.
import { startMockClickHouse } from "./mock-clickhouse.js";

export async function startApp(env = {}) {
  const clickhouse = await startMockClickHouse();
  Object.assign(process.env, {
    CLICKHOUSE_URL: clickhouse.url,
    CLICKHOUSE_USER: "tester",
    OSPHERE_AI: "off",
    OSPHERE_LOG_REQUESTS: "off",
    OSPHERE_GITHUB: "off",
    OSPHERE_DATA_END: "2026-03-01 00:00:00",
    OSPHERE_RATE_ASK: "1000",
    OSPHERE_RATE_SQL: "1000",
    ...env,
  });
  const { createApp } = await import("../../server/app.js");
  const server = createApp();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  return {
    base,
    clickhouse,
    get: (path, init) => fetch(base + path, init),
    post: (path, body, headers = {}) =>
      fetch(base + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await clickhouse.close();
    },
  };
}
