// Keeps the feature map and release plan internally consistent, and FEATURE_MAP.md in sync with it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PILLARS, VERSIONS, PHASE_TAGS } from "../../web/js/features.js";
import { renderFeatureMap } from "../../scripts/build-feature-map.js";

const all = PILLARS.flatMap((p) => p.features.map((f) => ({ ...f, pillar: p.id })));
const versionIds = VERSIONS.map((v) => v.id);
const PICTOGRAPHS = /[\p{Extended_Pictographic}\u2190-\u21FF\u00B7]/u;

test("pillar ids and feature names are unique", () => {
  assert.equal(new Set(PILLARS.map((p) => p.id)).size, PILLARS.length);
  const dupes = all.map((f) => f.name).filter((n, i, a) => a.indexOf(n) !== i);
  assert.deepEqual(dupes, []);
});

test("every feature is complete and uses known values", () => {
  for (const f of all) {
    assert.ok(versionIds.includes(f.release), `${f.name}: unknown release ${f.release}`);
    assert.ok(["P0", "P1", "P2"].includes(f.priority), `${f.name}: priority`);
    assert.ok(["live", "planned"].includes(f.status), `${f.name}: status`);
    assert.ok(f.desc.length >= 30 && f.desc.endsWith("."), `${f.name}: description should be a full sentence`);
  }
});

test("live features belong to released versions, released versions have no planned P0 work", () => {
  const released = new Set(VERSIONS.filter((v) => v.status === "released").map((v) => v.id));
  for (const f of all) {
    if (f.status === "live") assert.ok(released.has(f.release), `${f.name} is live but ${f.release} is not released`);
    if (released.has(f.release) && f.priority === "P0")
      assert.equal(f.status, "live", `${f.name} is a P0 of a released version`);
  }
});

test("versions are ordered, have three phases and exit criteria", () => {
  const nums = versionIds.map((id) => id.split(".").map(Number));
  for (let i = 1; i < nums.length; i++) {
    const [a, b] = [nums[i - 1], nums[i]];
    assert.ok(b[0] > a[0] || (b[0] === a[0] && b[1] > a[1]), `${versionIds[i]} after ${versionIds[i - 1]}`);
  }
  assert.equal(PHASE_TAGS.length, 3);
  for (const v of VERSIONS) {
    assert.equal(v.phases.length, 3, `${v.id} has three phases`);
    assert.ok(
      v.phases.every((p) => p.items.length > 0),
      `${v.id} phases list their work`
    );
    assert.ok(v.exit.length > 0, `${v.id} has exit criteria`);
    assert.ok(["released", "next", "waiting", "planned"].includes(v.status));
  }
  assert.equal(VERSIONS.filter((v) => v.status === "next").length, 1, "exactly one version is next");
});

test("every planned version owns at least one feature", () => {
  for (const v of VERSIONS)
    assert.ok(
      all.some((f) => f.release === v.id),
      `${v.id} has features`
    );
});

test("feature data contains no emoji or pictographs", () => {
  const text = JSON.stringify({ PILLARS, VERSIONS });
  assert.ok(!PICTOGRAPHS.test(text), "found a pictograph");
});

test("FEATURE_MAP.md matches features.js (run `npm run docs` if this fails)", async () => {
  const file = (await readFile(new URL("../../FEATURE_MAP.md", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  assert.equal(file, renderFeatureMap());
});
