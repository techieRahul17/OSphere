// Response compression and static-file caching.
// Static files are read and compressed once per modification time, then served from memory with an ETag.
// API responses are compressed on the fly when they are large enough to benefit.
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { promisify } from "node:util";
import zlib from "node:zlib";

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

/** Content types worth compressing. Fonts and images are already compressed. */
export const COMPRESSIBLE = /^(text\/|application\/(json|javascript)|image\/svg\+xml)/;

/** Smallest body worth compressing; below this the headers cost more than they save. */
export const MIN_COMPRESS_BYTES = 1024;

/**
 * Chooses a response encoding from an Accept-Encoding header: Brotli, then gzip, else none.
 * Honours q=0 ("not acceptable") and the * wildcard.
 */
export function pickEncoding(header) {
  if (!header || typeof header !== "string") return null;
  const accepted = new Map();
  for (const part of header.split(",")) {
    const [rawName, ...params] = part.toLowerCase().split(";");
    const name = rawName.trim();
    if (!name) continue;
    const q = params.map((p) => p.trim().match(/^q=([0-9.]+)$/)?.[1]).find(Boolean);
    accepted.set(name, q === undefined ? 1 : Number(q));
  }
  const ok = (enc) => (accepted.has(enc) ? accepted.get(enc) > 0 : (accepted.get("*") ?? 0) > 0);
  if (ok("br")) return "br";
  if (ok("gzip")) return "gzip";
  return null;
}

/** Compresses a JSON body synchronously (fast settings: API responses are small and dynamic). */
export function compressSync(buffer, encoding) {
  if (encoding === "br")
    return zlib.brotliCompressSync(buffer, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } });
  if (encoding === "gzip") return zlib.gzipSync(buffer, { level: 6 });
  return buffer;
}

export class StaticCache {
  constructor() {
    this.entries = new Map(); // file -> Promise<entry>
  }

  /**
   * Returns { raw, etag, mtimeMs, variants: { br?, gzip? } } for a file, reading and compressing it only
   * when it is new or has changed on disk.
   */
  async get(file, contentType) {
    const { mtimeMs, size } = await stat(file);
    const cached = this.entries.get(file);
    if (cached) {
      const entry = await cached;
      if (entry.mtimeMs === mtimeMs && entry.raw.length === size) return entry;
    }
    const pending = this.#load(file, contentType, mtimeMs);
    this.entries.set(file, pending);
    pending.catch(() => this.entries.delete(file));
    return pending;
  }

  async #load(file, contentType, mtimeMs) {
    const raw = await readFile(file);
    const etag = `"${createHash("sha1").update(raw).digest("base64url").slice(0, 22)}"`;
    const variants = {};
    if (COMPRESSIBLE.test(contentType) && raw.length >= MIN_COMPRESS_BYTES) {
      const [br, gz] = await Promise.all([
        brotli(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }),
        gzip(raw, { level: 9 }),
      ]);
      if (br.length < raw.length) variants.br = br;
      if (gz.length < raw.length) variants.gzip = gz;
    }
    return { raw, etag, mtimeMs, variants };
  }
}

/** True when the request's If-None-Match matches the ETag (weak comparison, as for GET). */
export function notModified(req, etag) {
  const header = req.headers["if-none-match"];
  if (!header) return false;
  if (header.trim() === "*") return true;
  return header.split(",").some((t) => t.trim().replace(/^W\//, "") === etag);
}
