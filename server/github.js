// What a repository is, and its totals today, from the GitHub REST API. The event data cannot say either:
// events carry no language or license, and counting star events never subtracts removed stars.
// Optional by design: every failure becomes a status, and the page works without it.
import { config } from "./config.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 2000;
const cache = new Map(); // lower-case repo -> { expires, value }
const pending = new Map(); // lower-case repo -> Promise, so a burst of visitors costs one request
let pausedUntil = 0;

export function shapeMetadata(r) {
  const license = r.license?.spdx_id;
  return {
    full_name: r.full_name,
    description: r.description || null,
    language: r.language || null,
    topics: (r.topics ?? []).slice(0, 8),
    license: license && license !== "NOASSERTION" ? license : null,
    owner_type: r.owner?.type === "Organization" ? "organization" : "person",
    archived: Boolean(r.archived),
    stars: r.stargazers_count,
    forks: r.forks_count,
    open_issues_and_prs: r.open_issues_count,
  };
}

/** Milliseconds to wait after a refused request: GitHub names the time in one of two headers. */
export function pauseMs(headers, now = Date.now()) {
  const retry = Number(headers.get("retry-after"));
  if (retry > 0) return retry * 1000;
  const reset = Number(headers.get("x-ratelimit-reset")) * 1000;
  return Math.max(reset - now, 60_000);
}

/** @returns {Promise<{ repo: string, status: "ok"|"not_found"|"unavailable"|"off", as_of: string|null, metadata: object|null }>} */
export async function repoMetadata(repo) {
  const none = (status) => ({ repo, status, as_of: null, metadata: null });
  if (!config.github.enabled) return none("off");
  const [owner, name] = repo.split("/");
  // "." and ".." are valid for the pattern but would change the request path.
  if (/^\.+$/.test(owner) || /^\.+$/.test(name)) return none("not_found");

  const key = repo.toLowerCase();
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return { ...hit.value, repo };
  if (Date.now() < pausedUntil) return none("unavailable");
  if (!pending.has(key))
    pending.set(
      key,
      load(key, owner, name, none).finally(() => pending.delete(key))
    );
  return { ...(await pending.get(key)), repo };
}

async function load(key, owner, name, none) {
  let value;
  try {
    const res = await fetch(`${config.github.url}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "OSphere",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(config.github.token ? { Authorization: `Bearer ${config.github.token}` } : {}),
      },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 403 || res.status === 429) {
      pausedUntil = Date.now() + pauseMs(res.headers);
      return none("unavailable");
    }
    if (res.status === 404 || res.status === 451) value = none("not_found");
    else if (!res.ok) return none("unavailable");
    else {
      const body = await res.json();
      // The token may be able to read private repositories; visitors may not.
      value =
        body.private === false
          ? { ...none("ok"), as_of: new Date().toISOString(), metadata: shapeMetadata(body) }
          : none("not_found");
    }
  } catch {
    return none("unavailable");
  }
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(key, { expires: Date.now() + DAY_MS, value });
  return value;
}
