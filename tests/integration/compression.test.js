// Compression and caching over real HTTP. Uses node:http directly, because fetch decompresses transparently.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import zlib from "node:zlib";
import { readFile } from "node:fs/promises";
import { startApp } from "../helpers/app.js";
import pkg from "../../package.json" with { type: "json" };

let app;
before(async () => (app = await startApp()));
after(() => app.close());

function raw(path, headers = {}, method = "GET") {
  return new Promise((resolve, reject) => {
    const req = http.request(app.base + path, { method, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
}

const echarts = await readFile(new URL("../../node_modules/echarts/dist/echarts.min.js", import.meta.url));

test("large scripts are served with Brotli to clients that accept it", async () => {
  const res = await raw("/vendor/echarts.min.js", { "accept-encoding": "gzip, br" });
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-encoding"], "br");
  assert.equal(res.headers.vary, "Accept-Encoding");
  assert.equal(Number(res.headers["content-length"]), res.body.length);
  assert.ok(res.body.length < echarts.length / 2.5, `${res.body.length} bytes is not much smaller`);
  assert.deepEqual(zlib.brotliDecompressSync(res.body), echarts);
});

test("gzip and identity are served to clients that ask for them", async () => {
  const gz = await raw("/vendor/echarts.min.js", { "accept-encoding": "gzip" });
  assert.equal(gz.headers["content-encoding"], "gzip");
  assert.deepEqual(zlib.gunzipSync(gz.body), echarts);
  const plain = await raw("/vendor/echarts.min.js");
  assert.equal(plain.headers["content-encoding"], undefined);
  assert.deepEqual(plain.body, echarts);
});

test("fonts are never re-compressed", async () => {
  const res = await raw("/fonts/plex-sans-400.woff2", { "accept-encoding": "br" });
  assert.equal(res.headers["content-encoding"], undefined);
});

test("unchanged files revalidate with 304 and no body", async () => {
  const first = await raw("/css/app.css", { "accept-encoding": "br" });
  assert.ok(first.headers.etag);
  const again = await raw("/css/app.css", { "if-none-match": first.headers.etag });
  assert.equal(again.status, 304);
  assert.equal(again.body.length, 0);
  assert.equal(again.headers.etag, first.headers.etag);
  assert.ok(again.headers["content-security-policy"], "security headers on 304 too");
  const changed = await raw("/css/app.css", { "if-none-match": '"stale"' });
  assert.equal(changed.status, 200);
});

test("the app shell revalidates on every load so deploys show up immediately", async () => {
  const res = await raw("/");
  assert.equal(res.headers["cache-control"], "no-cache");
  assert.ok(res.headers.etag);
});

test("HEAD on a compressed file reports the compressed length without a body", async () => {
  const res = await raw("/vendor/echarts.min.js", { "accept-encoding": "br" }, "HEAD");
  assert.equal(res.status, 200);
  assert.ok(Number(res.headers["content-length"]) > 100_000);
  assert.equal(res.body.length, 0);
});

test("large API responses are compressed, small ones are not", async () => {
  const big = await raw("/api/pulse", { "accept-encoding": "br" });
  assert.equal(big.headers["content-encoding"], "br");
  assert.equal(JSON.parse(zlib.brotliDecompressSync(big.body)).totals.stars, 109271);
  const small = await raw("/api/live", { "accept-encoding": "br" });
  assert.equal(small.headers["content-encoding"], undefined);
  assert.deepEqual(JSON.parse(small.body), { ok: true, version: pkg.version });
});
