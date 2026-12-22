// Repository metadata from a stand-in for the GitHub API: caching, limits, private repositories and failures.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startApp } from "../helpers/app.js";

const REACT = {
  full_name: "react/react",
  description: "The library for web and native user interfaces.",
  language: "JavaScript",
  topics: ["ui", "javascript"],
  license: { spdx_id: "MIT" },
  owner: { type: "Organization" },
  archived: false,
  private: false,
  stargazers_count: 240_000,
  forks_count: 50_000,
  open_issues_count: 900,
};
let github;
let app;
const seen = [];
let limited = false;

before(async () => {
  github = http.createServer((req, res) => {
    seen.push({ url: req.url, auth: req.headers.authorization });
    const send = (status, body, headers = {}) =>
      res.writeHead(status, { "Content-Type": "application/json", ...headers }).end(JSON.stringify(body));
    if (limited) return send(403, { message: "rate limit" }, { "Retry-After": "120" });
    if (req.url === "/repos/facebook/react") return send(301, {}, { Location: "/repositories/1" });
    if (req.url === "/repositories/1") return send(200, REACT);
    if (req.url === "/repos/acme/secret") return send(200, { ...REACT, full_name: "acme/secret", private: true });
    if (req.url === "/repos/acme/broken") return send(500, {});
    send(404, { message: "Not Found" });
  });
  await new Promise((r) => github.listen(0, "127.0.0.1", r));
  app = await startApp({
    OSPHERE_GITHUB: "on",
    OSPHERE_GITHUB_URL: `http://127.0.0.1:${github.address().port}`,
    OSPHERE_GITHUB_TOKEN: "test-token",
  });
});
after(async () => {
  await app.close();
  await new Promise((r) => github.close(r));
});
const meta = async (repo) => (await app.get(`/api/repo/${repo}/metadata`)).json();

test("follows a rename, sends the token, and asks GitHub once for a burst and for later visits", async () => {
  const [a, b] = await Promise.all([meta("facebook/react"), meta("Facebook/React")]);
  assert.equal(a.status, "ok");
  assert.equal(a.metadata.full_name, "react/react");
  assert.equal(a.metadata.license, "MIT");
  assert.equal(b.repo, "Facebook/React");
  await meta("facebook/react");
  assert.equal(seen.filter((r) => r.url === "/repos/facebook/react").length, 1);
  assert.equal(seen[0].auth, "Bearer test-token");
});

test("a private repository the token can read looks like a missing one", async () => {
  const body = await meta("acme/secret");
  assert.equal(body.status, "not_found");
  assert.equal(body.metadata, null);
  assert.equal((await meta("acme/none")).status, "not_found");
});

test("names made of dots never reach GitHub", async () => {
  const count = seen.length;
  assert.equal((await meta("%2E%2E%2E/%2E%2E%2E")).status, "not_found");
  assert.equal(seen.length, count);
});

test("errors are not cached; a rate limit pauses requests but keeps cached answers", async () => {
  await meta("acme/broken");
  await meta("acme/broken");
  assert.equal(seen.filter((r) => r.url === "/repos/acme/broken").length, 2);
  limited = true;
  assert.equal((await meta("acme/one")).status, "unavailable");
  const count = seen.length;
  assert.equal((await meta("acme/two")).status, "unavailable");
  assert.equal(seen.length, count);
  assert.equal((await meta("facebook/react")).status, "ok");
});
