// Runs OSphere against the mock ClickHouse for browser tests: node tests/helpers/e2e-server.js [port]
import { startApp } from "./app.js";

const port = Number(process.argv[2] || process.env.E2E_PORT || 4400);
const app = await startApp({ OSPHERE_RATE_ASK: "0", OSPHERE_RATE_SQL: "0" });

// startApp listens on a random port; put a fixed-port proxy in front so Playwright knows where to go.
const http = await import("node:http");
const target = new URL(app.base);
const proxy = http.createServer((req, res) => {
  const upstream = http.request(
    { host: target.hostname, port: target.port, path: req.url, method: req.method, headers: req.headers },
    (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    }
  );
  upstream.on("error", () => res.destroy());
  req.pipe(upstream);
});
proxy.listen(port, "127.0.0.1", () => console.log(`OSphere e2e server on http://127.0.0.1:${port}`));

const stop = async () => {
  proxy.close();
  await app.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
