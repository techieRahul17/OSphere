// OSphere HTTP application: JSON API under /api and the static web app from /web. No framework needed.
// createApp() returns an http.Server that is not listening yet; server/index.js starts it, tests start their own.
import http from "node:http";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { query, ping, ClickHouseError } from "./clickhouse.js";
import * as Q from "./queries.js";
import { guardSql, SqlGuardError } from "./sqlGuard.js";
import { questionToSql, repoBrief, aiStatus } from "./ai/index.js";
import { RateLimiter, clientKey } from "./http/rateLimit.js";
import { repoMetadata } from "./github.js";
import { StaticCache, pickEncoding, compressSync, notModified, MIN_COMPRESS_BYTES } from "./http/compression.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const WEB = path.join(root, "web");
const MODULES = path.join(root, "node_modules");

// Third-party files served from node_modules, by exact path only.
const STATIC_ALIASES = {
  "/vendor/echarts.min.js": path.join(MODULES, "echarts", "dist", "echarts.min.js"),
  "/fonts/plex-sans-400.woff2": path.join(
    MODULES,
    "@fontsource",
    "ibm-plex-sans",
    "files",
    "ibm-plex-sans-latin-400-normal.woff2"
  ),
  "/fonts/plex-sans-500.woff2": path.join(
    MODULES,
    "@fontsource",
    "ibm-plex-sans",
    "files",
    "ibm-plex-sans-latin-500-normal.woff2"
  ),
  "/fonts/plex-sans-600.woff2": path.join(
    MODULES,
    "@fontsource",
    "ibm-plex-sans",
    "files",
    "ibm-plex-sans-latin-600-normal.woff2"
  ),
  "/fonts/plex-condensed-500.woff2": path.join(
    MODULES,
    "@fontsource",
    "ibm-plex-sans-condensed",
    "files",
    "ibm-plex-sans-condensed-latin-500-normal.woff2"
  ),
  "/fonts/plex-condensed-600.woff2": path.join(
    MODULES,
    "@fontsource",
    "ibm-plex-sans-condensed",
    "files",
    "ibm-plex-sans-condensed-latin-600-normal.woff2"
  ),
  "/fonts/plex-mono-400.woff2": path.join(
    MODULES,
    "@fontsource",
    "ibm-plex-mono",
    "files",
    "ibm-plex-mono-latin-400-normal.woff2"
  ),
};

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

export const SECURITY_HEADERS = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://github.com https://avatars.githubusercontent.com",
    "font-src 'self'",
    "connect-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; "),
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

export class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

export const REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
export const LOGIN_RE = /^[A-Za-z0-9_.[\]-]{1,60}$/;

function repoParam(owner, name) {
  const repo = `${decodeURIComponent(owner)}/${decodeURIComponent(name)}`;
  if (!REPO_RE.test(repo)) throw new HttpError(400, "Repository names look like owner/name.");
  return repo;
}

function daysParam(url, allowed) {
  const d = Number(url.searchParams.get("days") || 7);
  if (!allowed.includes(d)) throw new HttpError(400, `days must be one of ${allowed.join(", ")}.`);
  return d;
}

async function readJson(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 100_000) throw new HttpError(413, "The request body is larger than 100 KB.");
  }
  try {
    const value = JSON.parse(body || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("not an object");
    return value;
  } catch {
    throw new HttpError(400, "The request body must be a JSON object.");
  }
}

export function createApp() {
  const statics = new StaticCache();
  const limits = {
    ask: new RateLimiter(config.rateLimit.askPerMinute),
    sql: new RateLimiter(config.rateLimit.sqlPerMinute),
    brief: new RateLimiter(config.rateLimit.askPerMinute),
  };
  const limit = (name, req) => {
    const r = limits[name].take(clientKey(req, config.trustProxy));
    if (!r.allowed)
      throw new HttpError(429, `Too many requests. Try again in ${r.retryAfterSec} s.`, {
        "Retry-After": String(r.retryAfterSec),
      });
  };

  // Each route: [method, regex, handler(match, url, req)]
  const routes = [
    [
      "GET",
      /^\/api\/health$/,
      async () => {
        let clickhouse;
        try {
          clickhouse = { ok: true, latencyMs: await ping(), url: config.clickhouse.url };
        } catch (err) {
          clickhouse = { ok: false, error: err.message, url: config.clickhouse.url };
        }
        return {
          version: config.version,
          clickhouse,
          ai: aiStatus(),
          dataEnd: await Q.dataEnd().catch(() => config.dataEnd),
        };
      },
    ],
    ["GET", /^\/api\/pulse$/, () => Q.pulse()],
    ["GET", /^\/api\/coverage$/, () => Q.coverage()],
    ["GET", /^\/api\/trending$/, (m, url) => Q.trending(daysParam(url, [1, 7, 30]))],
    ["GET", /^\/api\/creators$/, (m, url) => Q.risingCreators(daysParam(url, [1, 7, 30]))],
    [
      "GET",
      /^\/api\/search$/,
      (m, url) => {
        const q = (url.searchParams.get("q") || "").trim();
        if (q.length < 2) return { repos: [], developers: [] };
        if (q.length > 80) throw new HttpError(400, "Search text can be at most 80 characters.");
        return Q.search(q);
      },
    ],
    [
      "GET",
      /^\/api\/repo\/([^/]+)\/([^/]+)\/overview$/,
      async (m) => {
        const repo = repoParam(m[1], m[2]);
        const o = await Q.repoOverview(repo);
        if (!o.found) {
          const canonical = await Q.resolveRepo(repo);
          if (canonical && canonical !== repo) return { ...o, redirect: canonical };
        }
        return o;
      },
    ],
    ["GET", /^\/api\/repo\/([^/]+)\/([^/]+)\/stars$/, (m) => Q.repoStars(repoParam(m[1], m[2]))],
    ["GET", /^\/api\/repo\/([^/]+)\/([^/]+)\/flow$/, (m) => Q.repoFlow(repoParam(m[1], m[2]))],
    ["GET", /^\/api\/repo\/([^/]+)\/([^/]+)\/heatmap$/, (m) => Q.repoHeatmap(repoParam(m[1], m[2]))],
    ["GET", /^\/api\/repo\/([^/]+)\/([^/]+)\/contributors$/, (m) => Q.repoContributors(repoParam(m[1], m[2]))],
    ["GET", /^\/api\/repo\/([^/]+)\/([^/]+)\/lifecycle$/, (m) => Q.repoLifecycle(repoParam(m[1], m[2]))],
    ["GET", /^\/api\/repo\/([^/]+)\/([^/]+)\/bus-factor$/, (m) => Q.repoBusFactor(repoParam(m[1], m[2]))],
    ["GET", /^\/api\/repo\/([^/]+)\/([^/]+)\/health$/, (m) => Q.repoHealth(repoParam(m[1], m[2]))],
    ["GET", /^\/api\/repo\/([^/]+)\/([^/]+)\/star-accounts$/, (m) => Q.repoStarAccounts(repoParam(m[1], m[2]))],
    ["GET", /^\/api\/repo\/([^/]+)\/([^/]+)\/releases$/, (m) => Q.repoReleases(repoParam(m[1], m[2]))],
    ["GET", /^\/api\/repo\/([^/]+)\/([^/]+)\/peers$/, (m) => Q.repoPeers(repoParam(m[1], m[2]))],
    ["GET", /^\/api\/repo\/([^/]+)\/([^/]+)\/metadata$/, (m) => repoMetadata(repoParam(m[1], m[2]))],
    [
      "POST",
      /^\/api\/repo\/([^/]+)\/([^/]+)\/brief$/,
      async (m, url, req) => {
        limit("brief", req);
        const repo = repoParam(m[1], m[2]);
        const o = await Q.repoOverview(repo);
        if (!o.found) throw new HttpError(404, `No public activity found for ${repo}.`);
        const { statistics, found, ...metrics } = o;
        return repoBrief(metrics);
      },
    ],
    [
      "GET",
      /^\/api\/compare$/,
      (m, url) => {
        const repos = [
          ...new Set(
            (url.searchParams.get("repos") || "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          ),
        ];
        if (repos.length < 2 || repos.length > 4) throw new HttpError(400, "Choose 2 to 4 repositories to compare.");
        for (const r of repos)
          if (!REPO_RE.test(r)) throw new HttpError(400, `"${r}" is not a repository name (owner/name).`);
        return Q.compare(repos);
      },
    ],
    [
      "GET",
      /^\/api\/developer\/([^/]+)$/,
      (m) => {
        const login = decodeURIComponent(m[1]);
        if (!LOGIN_RE.test(login)) throw new HttpError(400, "GitHub usernames use letters, numbers and hyphens.");
        return Q.developer(login);
      },
    ],
    [
      "POST",
      /^\/api\/sql$/,
      async (m, url, req) => {
        limit("sql", req);
        const { sql } = await readJson(req);
        const safe = guardSql(sql);
        const t0 = Date.now();
        const r = await query(safe, {}, { cache: true });
        return { ...r, wallMs: Date.now() - t0 };
      },
    ],
    [
      "POST",
      /^\/api\/ask$/,
      async (m, url, req) => {
        limit("ask", req);
        const { question } = await readJson(req);
        if (typeof question !== "string" || question.trim().length < 3)
          throw new HttpError(400, "Type a question of at least 3 characters.");
        if (question.length > 1000) throw new HttpError(400, "Questions can be at most 1,000 characters.");
        const end = await Q.dataEnd();
        const plan = await questionToSql(question.trim(), end);
        let result = null;
        let error = null;
        try {
          const t0 = Date.now();
          result = await query(guardSql(plan.sql), {}, { cache: true });
          result.wallMs = Date.now() - t0;
        } catch (err) {
          if (!(err instanceof SqlGuardError || err instanceof ClickHouseError)) throw err;
          error = err.message;
        }
        return { question, ...plan, result, error };
      },
    ],
  ];

  async function handleApi(req, res, url) {
    if (url.pathname === "/api/live") return send(res, 200, { ok: true, version: config.version });
    for (const [method, re, handler] of routes) {
      const m = url.pathname.match(re);
      if (!m) continue;
      if (req.method !== method)
        return send(res, 405, { error: `Use ${method} for this endpoint.` }, { Allow: method });
      try {
        return send(res, 200, await handler(m, url, req));
      } catch (err) {
        if (err instanceof HttpError) return send(res, err.status, { error: err.message }, err.headers);
        if (err instanceof SqlGuardError) return send(res, 400, { error: err.message });
        if (err instanceof ClickHouseError)
          return send(res, err.code === "UNREACHABLE" ? 503 : 400, { error: err.message });
        if (err instanceof URIError) return send(res, 400, { error: "The URL contains invalid percent-encoding." });
        console.error(err);
        return send(res, 500, { error: "The server hit an unexpected error. Check the server log for details." });
      }
    }
    return send(res, 404, { error: "There is no API endpoint at this path." });
  }

  async function serveStatic(req, res, url) {
    let file = STATIC_ALIASES[url.pathname];
    let longCache = Boolean(file);
    if (!file) {
      let rel;
      try {
        rel = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
      } catch {
        return send(res, 400, { error: "The URL contains invalid percent-encoding." });
      }
      file = path.normalize(path.join(WEB, rel));
      if (!file.startsWith(WEB + path.sep)) return send(res, 403, { error: "Forbidden." });
    }
    try {
      if (!(await stat(file)).isFile()) throw new Error("not a file");
    } catch {
      if (path.extname(url.pathname)) return send(res, 404, { error: "File not found." });
      file = path.join(WEB, "index.html"); // client-side routes fall back to the app shell
      longCache = false;
    }
    const type = MIME[path.extname(file)] || "application/octet-stream";
    const entry = await statics.get(file, type);
    const headers = {
      ...SECURITY_HEADERS,
      "Content-Type": type,
      "Cache-Control": longCache ? "public, max-age=86400" : "no-cache",
      ETag: entry.etag,
      Vary: "Accept-Encoding",
    };
    if (notModified(req, entry.etag)) {
      res.writeHead(304, headers);
      return res.end();
    }
    const encoding = pickEncoding(req.headers["accept-encoding"]);
    const body = (encoding && entry.variants[encoding]) || entry.raw;
    if (body !== entry.raw) headers["Content-Encoding"] = encoding;
    headers["Content-Length"] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === "HEAD" ? undefined : body);
  }

  return http.createServer(async (req, res) => {
    const started = process.hrtime.bigint();
    const url = new URL(req.url, "http://localhost");
    if (config.logRequests && url.pathname.startsWith("/api/")) {
      res.on("finish", () => {
        const ms = Number(process.hrtime.bigint() - started) / 1e6;
        console.log(
          JSON.stringify({
            t: new Date().toISOString(),
            method: req.method,
            path: url.pathname,
            status: res.statusCode,
            ms: Math.round(ms),
          })
        );
      });
    }
    try {
      if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
      if (req.method !== "GET" && req.method !== "HEAD")
        return send(res, 405, { error: "Only GET and HEAD are supported here." }, { Allow: "GET, HEAD" });
      return await serveStatic(req, res, url);
    } catch (err) {
      console.error(err);
      if (!res.headersSent)
        send(res, 500, { error: "The server hit an unexpected error. Check the server log for details." });
    }
  });
}

function send(res, status, body, headers = {}) {
  let payload = Buffer.from(JSON.stringify(body));
  const out = {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    Vary: "Accept-Encoding",
    ...headers,
  };
  const encoding = payload.length >= MIN_COMPRESS_BYTES ? pickEncoding(res.req?.headers["accept-encoding"]) : null;
  if (encoding) {
    payload = compressSync(payload, encoding);
    out["Content-Encoding"] = encoding;
  }
  out["Content-Length"] = payload.length;
  res.writeHead(status, out);
  res.end(res.req?.method === "HEAD" ? undefined : payload);
}

/** Every API endpoint, for documentation and contract tests. */
export const API_ROUTES = [
  { method: "GET", path: "/api/live" },
  { method: "GET", path: "/api/health" },
  { method: "GET", path: "/api/pulse" },
  { method: "GET", path: "/api/coverage" },
  { method: "GET", path: "/api/trending" },
  { method: "GET", path: "/api/creators" },
  { method: "GET", path: "/api/search" },
  { method: "GET", path: "/api/repo/{owner}/{name}/overview" },
  { method: "GET", path: "/api/repo/{owner}/{name}/stars" },
  { method: "GET", path: "/api/repo/{owner}/{name}/flow" },
  { method: "GET", path: "/api/repo/{owner}/{name}/heatmap" },
  { method: "GET", path: "/api/repo/{owner}/{name}/contributors" },
  { method: "GET", path: "/api/repo/{owner}/{name}/lifecycle" },
  { method: "GET", path: "/api/repo/{owner}/{name}/bus-factor" },
  { method: "GET", path: "/api/repo/{owner}/{name}/health" },
  { method: "GET", path: "/api/repo/{owner}/{name}/star-accounts" },
  { method: "GET", path: "/api/repo/{owner}/{name}/releases" },
  { method: "GET", path: "/api/repo/{owner}/{name}/peers" },
  { method: "GET", path: "/api/repo/{owner}/{name}/metadata" },
  { method: "POST", path: "/api/repo/{owner}/{name}/brief" },
  { method: "GET", path: "/api/compare" },
  { method: "GET", path: "/api/developer/{login}" },
  { method: "POST", path: "/api/sql" },
  { method: "POST", path: "/api/ask" },
];
