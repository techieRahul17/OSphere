// The container image is only built in CI, so check here that everything the Dockerfile copies is in the build context.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

/** .dockerignore semantics for the simple patterns used here: the last matching rule wins, "!" re-includes. */
function ignored(path, rules) {
  let out = false;
  for (const rule of rules) {
    const negate = rule.startsWith("!");
    const pattern = (negate ? rule.slice(1) : rule).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*");
    if (new RegExp(`^${pattern}(/|$)`).test(path)) out = !negate;
  }
  return out;
}

test("every file the Dockerfile copies exists and is not excluded by .dockerignore", () => {
  const rules = read(".dockerignore").split(/\r?\n/).filter(Boolean);
  const sources = [...read("Dockerfile").matchAll(/^COPY (?!--from)(.+)$/gm)].flatMap((m) =>
    m[1].trim().split(/\s+/).slice(0, -1)
  );
  assert.ok(sources.length >= 5);
  for (const source of sources.map((s) => s.replace(/^\.\//, ""))) {
    assert.ok(existsSync(new URL(`../../${source}`, import.meta.url)), `${source} does not exist`);
    assert.equal(ignored(source, rules), false, `${source} is excluded by .dockerignore`);
  }
  assert.equal(ignored(".env", rules), true, "secrets stay out of the image");
  assert.equal(ignored("scripts/build-feature-map.js", rules), true);
});
