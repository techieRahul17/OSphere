// Contract tests: contracts/openapi.json is the published API. These tests fail when
//  - a route exists in the server but not in the contract, or the other way round;
//  - a response (success or error) does not validate against the schema declared for its status code.
// Response schemas are closed (additionalProperties: false), so an undocumented field is a contract change too.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import { startApp } from "../helpers/app.js";
import { KNOWN_REPO, KNOWN_DEV } from "../helpers/mock-clickhouse.js";

const doc = JSON.parse(await readFile(new URL("../../contracts/openapi.json", import.meta.url), "utf8"));
const ajv = new Ajv2020({ strict: false, allErrors: true });
ajv.addSchema(doc, "openapi");

const pointer = (s) => s.replace(/~/g, "~0").replace(/\//g, "~1");

function validatorFor(path, method, status) {
  const op = doc.paths[path]?.[method.toLowerCase()];
  assert.ok(op, `${method} ${path} is not in the contract`);
  let response = op.responses[String(status)];
  assert.ok(response, `${method} ${path} does not document status ${status}`);
  if (response.$ref) response = response.$ref.replace("#/", "openapi#/");
  const ref =
    typeof response === "string"
      ? `${response}/content/application~1json/schema`
      : `openapi#/paths/${pointer(path)}/${method.toLowerCase()}/responses/${status}/content/application~1json/schema`;
  const validate = ajv.getSchema(ref);
  assert.ok(validate, `no schema at ${ref}`);
  return validate;
}

let app;
before(async () => (app = await startApp({ OSPHERE_RATE_ASK: "3" })));
after(() => app.close());

test("the contract is a valid OpenAPI 3.1 document with unique operation ids", () => {
  assert.equal(doc.openapi, "3.1.0");
  const ids = Object.values(doc.paths).flatMap((ops) => Object.values(ops).map((op) => op.operationId));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ajv.getSchema("openapi#/components/schemas/Error"));
});

test("the validators are strict: drift in either direction fails", () => {
  const validate = validatorFor("/api/live", "GET", 200);
  assert.equal(validate({ ok: true, version: "0.1.0" }), true);
  assert.equal(validate({ ok: true, version: "0.1.0", extra: 1 }), false, "undocumented field");
  assert.equal(validate({ ok: true }), false, "missing field");
  const overview = validatorFor("/api/repo/{owner}/{name}/overview", "GET", 200);
  assert.equal(overview({ repo: "a/b" }), false);
});

test("the contract version matches package.json", async () => {
  const pkg = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
  assert.equal(doc.info.version, pkg.version);
});

test("every server route is in the contract and every contract operation is served", async () => {
  const { API_ROUTES } = await import("../../server/app.js");
  const served = API_ROUTES.map((r) => `${r.method} ${r.path}`).sort();
  const documented = Object.entries(doc.paths)
    .flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${p}`))
    .sort();
  assert.deepEqual(served, documented);
});

// [method, contract path, request path, body, expected status]
const CASES = [
  ["GET", "/api/live", "/api/live", null, 200],
  ["GET", "/api/health", "/api/health", null, 200],
  ["GET", "/api/pulse", "/api/pulse", null, 200],
  ["GET", "/api/coverage", "/api/coverage", null, 200],
  ["GET", "/api/trending", "/api/trending?days=7", null, 200],
  ["GET", "/api/trending", "/api/trending?days=5", null, 400],
  ["GET", "/api/creators", "/api/creators?days=30", null, 200],
  ["GET", "/api/creators", "/api/creators?days=0", null, 400],
  ["GET", "/api/search", "/api/search?q=react", null, 200],
  ["GET", "/api/search", "/api/search?q=r", null, 200],
  ["GET", "/api/search", "/api/search?q=" + "x".repeat(81), null, 400],
  ["GET", "/api/repo/{owner}/{name}/overview", `/api/repo/${KNOWN_REPO}/overview`, null, 200],
  ["GET", "/api/repo/{owner}/{name}/overview", "/api/repo/Facebook/REACT/overview", null, 200],
  ["GET", "/api/repo/{owner}/{name}/overview", "/api/repo/nobody/nothing/overview", null, 200],
  ["GET", "/api/repo/{owner}/{name}/overview", "/api/repo/bad%20owner/x/overview", null, 400],
  ["GET", "/api/repo/{owner}/{name}/stars", `/api/repo/${KNOWN_REPO}/stars`, null, 200],
  ["GET", "/api/repo/{owner}/{name}/flow", `/api/repo/${KNOWN_REPO}/flow`, null, 200],
  ["GET", "/api/repo/{owner}/{name}/heatmap", `/api/repo/${KNOWN_REPO}/heatmap`, null, 200],
  ["GET", "/api/repo/{owner}/{name}/contributors", `/api/repo/${KNOWN_REPO}/contributors`, null, 200],
  ["GET", "/api/repo/{owner}/{name}/lifecycle", `/api/repo/${KNOWN_REPO}/lifecycle`, null, 200],
  ["GET", "/api/repo/{owner}/{name}/lifecycle", "/api/repo/nobody/nothing/lifecycle", null, 200],
  ["GET", "/api/repo/{owner}/{name}/bus-factor", `/api/repo/${KNOWN_REPO}/bus-factor`, null, 200],
  ["GET", "/api/repo/{owner}/{name}/bus-factor", "/api/repo/nobody/nothing/bus-factor", null, 200],
  ["GET", "/api/repo/{owner}/{name}/health", `/api/repo/${KNOWN_REPO}/health`, null, 200],
  ["GET", "/api/repo/{owner}/{name}/health", "/api/repo/nobody/nothing/health", null, 200],
  ["GET", "/api/repo/{owner}/{name}/star-accounts", `/api/repo/${KNOWN_REPO}/star-accounts`, null, 200],
  ["GET", "/api/repo/{owner}/{name}/star-accounts", "/api/repo/nobody/nothing/star-accounts", null, 200],
  ["GET", "/api/repo/{owner}/{name}/releases", `/api/repo/${KNOWN_REPO}/releases`, null, 200],
  ["GET", "/api/repo/{owner}/{name}/releases", "/api/repo/nobody/nothing/releases", null, 200],
  ["GET", "/api/repo/{owner}/{name}/peers", `/api/repo/${KNOWN_REPO}/peers`, null, 200],
  ["GET", "/api/repo/{owner}/{name}/peers", "/api/repo/nobody/nothing/peers", null, 200],
  ["GET", "/api/repo/{owner}/{name}/metadata", `/api/repo/${KNOWN_REPO}/metadata`, null, 200],
  ["POST", "/api/repo/{owner}/{name}/brief", `/api/repo/${KNOWN_REPO}/brief`, {}, 200],
  ["POST", "/api/repo/{owner}/{name}/brief", "/api/repo/nobody/nothing/brief", {}, 404],
  ["GET", "/api/compare", "/api/compare?repos=facebook/react,vuejs/core,sveltejs/svelte", null, 200],
  ["GET", "/api/compare", "/api/compare?repos=facebook/react", null, 400],
  ["GET", "/api/developer/{login}", `/api/developer/${KNOWN_DEV}`, null, 200],
  ["GET", "/api/developer/{login}", "/api/developer/ghost", null, 200],
  ["GET", "/api/developer/{login}", "/api/developer/no%20spaces", null, 400],
  ["POST", "/api/sql", "/api/sql", { sql: "SELECT repo_name FROM github_events" }, 200],
  ["POST", "/api/sql", "/api/sql", { sql: "DELETE FROM github_events" }, 400],
  ["POST", "/api/sql", "/api/sql", { sql: "SELECT nope" }, 400],
  ["POST", "/api/ask", "/api/ask", { question: "Most forked repositories in the last 7 days" }, 200],
  ["POST", "/api/ask", "/api/ask", { question: "?" }, 400],
];

test("repository metadata with data matches the contract", async () => {
  const { shapeMetadata } = await import("../../server/github.js");
  const metadata = shapeMetadata({
    full_name: "react/react",
    owner: { type: "User" },
    topics: Array.from({ length: 20 }, (_, i) => `topic-${i}`),
    license: { spdx_id: "NOASSERTION" },
    stargazers_count: 1,
    forks_count: 2,
    open_issues_count: 3,
  });
  const validate = validatorFor("/api/repo/{owner}/{name}/metadata", "GET", 200);
  const body = { repo: "facebook/react", status: "ok", as_of: new Date().toISOString(), metadata };
  assert.ok(validate(body), JSON.stringify(validate.errors));
  assert.equal(metadata.license, null);
});

describe("responses match the contract", () => {
  for (const [method, path, url, body, status] of CASES) {
    test(`${method} ${url} -> ${status}`, async () => {
      const res = method === "GET" ? await app.get(url) : await app.post(url, body);
      assert.equal(res.status, status);
      const validate = validatorFor(path, method, status);
      const json = await res.json();
      assert.ok(validate(json), JSON.stringify(validate.errors, null, 2));
    });
  }

  test("429 responses match the contract and carry Retry-After", async () => {
    let res;
    for (let i = 0; i < 5; i++) res = await app.post("/api/ask", { question: "Most starred repositories" });
    assert.equal(res.status, 429);
    assert.ok(Number(res.headers.get("retry-after")) >= 1);
    const validate = validatorFor("/api/ask", "POST", 429);
    assert.ok(validate(await res.json()), JSON.stringify(validate.errors));
  });
});
