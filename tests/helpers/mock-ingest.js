// Test doubles for the loader: a GH Archive that serves gzipped hours, and a ClickHouse that accepts writes
// and keeps github_events and ingest_log in memory.
import http from "node:http";
import { gzipSync } from "node:zlib";

const listen = (server) =>
  new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`)));

/**
 * @param {Record<string, string[]>} files  archive name ("2026-02-10-15") to NDJSON lines
 */
export async function startMockArchive(files) {
  const state = { files, requests: [], broken: new Set() };
  const server = http.createServer((req, res) => {
    state.requests.push(req.url);
    const name = req.url.replace(/^\//, "").replace(/\.json\.gz$/, "");
    if (state.broken.has(name)) {
      res.writeHead(503).end("Service Unavailable");
      return;
    }
    if (!(name in state.files)) {
      res.writeHead(404).end("Not Found");
      return;
    }
    res.writeHead(200, { "Content-Type": "application/gzip" });
    res.end(gzipSync(state.files[name].join("\n") + "\n"));
  });
  const url = await listen(server);
  return { url, state, close: () => new Promise((r) => server.close(r)) };
}

export async function startMockWriter() {
  const state = {
    events: [],
    log: [],
    statements: [],
    daily: [], // rows the coverage query returns
    failInserts: 0, // fail this many github_events inserts, then succeed
  };
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const url = new URL(req.url, "http://x");
      const param = (k) => url.searchParams.get(`param_${k}`);
      const sql = url.searchParams.get("query") ?? body;
      state.statements.push(sql.replace(/\s+/g, " ").trim());
      const ok = (text = "") => res.writeHead(200).end(text);
      const json = (data) => ok(JSON.stringify({ data }));

      if (sql.startsWith("INSERT INTO github_events")) {
        if (state.failInserts > 0) {
          state.failInserts--;
          res
            .writeHead(500)
            .end("Code: 241. DB::Exception: Memory limit exceeded. (MEMORY_LIMIT_EXCEEDED) (version 25.1)");
          return;
        }
        state.events.push(
          ...body
            .trim()
            .split("\n")
            .map((l) => JSON.parse(l))
        );
        return ok();
      }
      if (sql.startsWith("INSERT INTO ingest_log")) {
        state.log.push(
          ...body
            .trim()
            .split("\n")
            .map((l) => JSON.parse(l))
        );
        return ok();
      }
      if (sql.startsWith("ALTER TABLE github_events DELETE")) {
        state.events = state.events.filter((e) => e.file_time !== param("ft"));
        return ok();
      }
      if (/^ALTER TABLE (repo_daily|actor_daily) DELETE WHERE file_time/.test(sql)) return ok();
      if (sql.includes("FROM ingest_log") && sql.includes("argMax(status, at) AS latest_status")) {
        const latest = latestStatuses(state.log);
        return json(
          [...latest]
            .filter(([h]) => h >= param("from") && h < param("to"))
            .map(([hour, status]) => ({
              hour_text: hour,
              latest_status: status,
            }))
        );
      }
      if (sql.includes("toString(toDate(created_at)) AS day")) {
        const [from, to] = [param("from").slice(0, 10), param("to").slice(0, 10)];
        return json(state.daily.filter((r) => r.day >= from && r.day < to));
      }
      if (sql.includes("max(hour)")) {
        const done = [...latestStatuses(state.log)].filter(([, s]) => s === "done").map(([h]) => h);
        return json([{ newest_hour: done.sort().at(-1) ?? "1970-01-01 00:00:00", n: done.length }]);
      }
      res.writeHead(400).end(`Code: 62. DB::Exception: Mock does not understand: ${sql.slice(0, 80)}`);
    });
  });
  const url = await listen(server);
  return { url, state, close: () => new Promise((r) => server.close(r)) };
}

function latestStatuses(log) {
  const latest = new Map();
  for (const row of log) {
    const prev = latest.get(row.hour);
    if (!prev || row.at >= prev.at) latest.set(row.hour, row);
  }
  return new Map([...latest].map(([h, r]) => [h, r.status]));
}
