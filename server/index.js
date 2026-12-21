// Process entry point: starts the HTTP server and shuts it down cleanly on SIGINT/SIGTERM.
import { createApp } from "./app.js";
import { config } from "./config.js";
import { aiStatus } from "./ai/index.js";

const server = createApp();

server.listen(config.port, config.host, () => {
  const ai = aiStatus();
  console.log(`OSphere ${config.version} listening on http://localhost:${config.port}`);
  console.log(`ClickHouse: ${config.clickhouse.url} (user ${config.clickhouse.user})`);
  console.log(`Data window ends: ${config.dataEnd}`);
  console.log(
    `Assistant: ${ai.enabled ? `model ${ai.model}` : `built-in rules (${ai.reason ?? "checking credentials"})`}`
  );
});

let closing = false;
function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`${signal} received, closing server`);
  server.close(() => process.exit(0));
  server.closeIdleConnections?.();
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
