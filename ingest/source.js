// Streams the events of one GH Archive hour without holding the file in memory.
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { archiveName } from "./hours.js";

/** The hour has not been published yet (or never will be). Not an error worth retrying soon. */
export class NotPublishedError extends Error {}

export const DEFAULT_ARCHIVE_URL = "https://data.gharchive.org";

export function archiveUrl(base, hour) {
  return `${base.replace(/\/+$/, "")}/${archiveName(hour)}.json.gz`;
}

/**
 * Yields { event } for each parsed line and { malformed: true } for lines that are not JSON.
 * @param {string} url
 * @param {{ fetch?: typeof fetch, timeoutMs?: number }} [options]
 */
export async function* readArchive(url, { fetch: doFetch = fetch, timeoutMs = 300_000 } = {}) {
  const res = await doFetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (res.status === 404) throw new NotPublishedError(`${url} is not published.`);
  if (!res.ok || !res.body) throw new Error(`GH Archive answered ${res.status} for ${url}.`);

  for await (const line of splitLines(Readable.fromWeb(res.body).pipe(createGunzip()))) {
    if (!line.trim()) continue;
    yield parseLine(line);
  }
}

/**
 * Splits a byte stream on "\n" only. readline also splits on a lone "\r", which GH Archive has inside
 * comment bodies, and would cut those events into fragments.
 */
export async function* splitLines(stream) {
  const decoder = new TextDecoder("utf-8");
  let rest = "";
  for await (const chunk of stream) {
    const text = rest + decoder.decode(chunk, { stream: true });
    const parts = text.split("\n");
    rest = parts.pop();
    yield* parts;
  }
  rest += decoder.decode();
  if (rest) yield rest;
}

// Raw control characters, which JSON does not allow inside strings.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f]/g;

/**
 * Parses one archive line. Some lines carry raw control characters inside strings, which JSON.parse rejects
 * but ClickHouse and GitHub accept; escape them and try once more.
 */
export function parseLine(line) {
  try {
    return { event: JSON.parse(line) };
  } catch {
    try {
      return {
        event: JSON.parse(line.replace(CONTROL_CHARS, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"))),
      };
    } catch {
      return { malformed: true };
    }
  }
}
