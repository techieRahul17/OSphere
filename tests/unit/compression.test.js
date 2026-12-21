import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, utimes, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { pickEncoding, compressSync, notModified, StaticCache, COMPRESSIBLE } from "../../server/http/compression.js";

test("pickEncoding prefers Brotli, then gzip", () => {
  assert.equal(pickEncoding("gzip, deflate, br"), "br");
  assert.equal(pickEncoding("gzip"), "gzip");
  assert.equal(pickEncoding("deflate"), null);
  assert.equal(pickEncoding(""), null);
  assert.equal(pickEncoding(undefined), null);
});

test("pickEncoding honours q=0 and the wildcard", () => {
  assert.equal(pickEncoding("br;q=0, gzip;q=0.5"), "gzip");
  assert.equal(pickEncoding("br;q=0, gzip;q=0"), null);
  assert.equal(pickEncoding("*"), "br");
  assert.equal(pickEncoding("*;q=0, gzip"), "gzip");
  assert.equal(pickEncoding("identity"), null);
  assert.equal(pickEncoding(" BR ; q=1 "), "br");
});

test("compressSync round-trips", () => {
  const body = Buffer.from(JSON.stringify({ rows: Array(200).fill({ repo: "facebook/react", stars: 1 }) }));
  assert.deepEqual(zlib.brotliDecompressSync(compressSync(body, "br")), body);
  assert.deepEqual(zlib.gunzipSync(compressSync(body, "gzip")), body);
  assert.equal(compressSync(body, null), body);
});

test("notModified compares ETags, including weak and listed ones", () => {
  const req = (v) => ({ headers: v === undefined ? {} : { "if-none-match": v } });
  assert.equal(notModified(req('"abc"'), '"abc"'), true);
  assert.equal(notModified(req('W/"abc"'), '"abc"'), true);
  assert.equal(notModified(req('"x", "abc"'), '"abc"'), true);
  assert.equal(notModified(req("*"), '"abc"'), true);
  assert.equal(notModified(req('"other"'), '"abc"'), false);
  assert.equal(notModified(req(undefined), '"abc"'), false);
});

test("only text-like types are compressed", () => {
  for (const t of ["text/css; charset=utf-8", "text/javascript", "application/json", "image/svg+xml"])
    assert.ok(COMPRESSIBLE.test(t), t);
  for (const t of ["font/woff2", "image/png", "application/octet-stream"]) assert.ok(!COMPRESSIBLE.test(t), t);
});

test("StaticCache compresses once and reloads when the file changes", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "osphere-"));
  try {
    const file = path.join(dir, "a.js");
    await writeFile(file, "const x = 1;\n".repeat(500));
    const cache = new StaticCache();
    const first = await cache.get(file, "text/javascript");
    assert.ok(first.variants.br.length < first.raw.length / 5);
    assert.ok(first.variants.gzip);
    assert.equal(await cache.get(file, "text/javascript"), first, "served from memory");

    await writeFile(file, "const y = 2;\n".repeat(500));
    const later = new Date(Date.now() + 5000);
    await utimes(file, later, later);
    const second = await cache.get(file, "text/javascript");
    assert.notEqual(second.etag, first.etag);
    assert.match(second.raw.toString(), /const y/);

    const small = path.join(dir, "b.css");
    await writeFile(small, "a{}");
    assert.deepEqual((await cache.get(small, "text/css")).variants, {}, "tiny files are not compressed");
    const font = path.join(dir, "c.woff2");
    await writeFile(font, Buffer.alloc(5000));
    assert.deepEqual((await cache.get(font, "font/woff2")).variants, {}, "fonts are not compressed");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("StaticCache forgets files that fail to load", async () => {
  const cache = new StaticCache();
  await assert.rejects(cache.get(path.join(tmpdir(), "does-not-exist-osphere.js"), "text/javascript"));
  assert.equal(cache.entries.size, 0);
});
