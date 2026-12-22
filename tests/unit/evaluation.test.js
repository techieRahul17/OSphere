// The evaluation has to be trusted before its score is: these tests check the judge and the question sets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { judge, normalLabel } from "../../eval/compare.js";
import { referenceQuestions } from "../../eval/questions.js";
import { heldOutQuestions } from "../../eval/held-out.js";
import { guardSql } from "../../server/sqlGuard.js";

const END = "2026-03-01 00:00:00";
const answer = (data, x, y) => ({
  explanation: "",
  notice: null,
  error: null,
  result: { data },
  chart: { type: "bar", x, y },
});
const repos = [
  { label: "a/one", value: 30 },
  { label: "b/two", value: 20 },
  { label: "c/three", value: 20 },
  { label: "d/four", value: 10 },
];
const rank = (rows, q = {}) =>
  judge(
    { kind: "rank", ...q },
    answer(
      rows.map(([repo, stars]) => ({ repo, stars })),
      "repo",
      "stars"
    ),
    [repos]
  );

test("there are 200 questions, none twice, and every reference query passes the SQL guard", () => {
  const all = [...referenceQuestions(END), ...heldOutQuestions(END)];
  assert.equal(all.length, 200);
  assert.equal(new Set(all.map((q) => q.question.toLowerCase())).size, 200);
  assert.equal(new Set(all.map((q) => q.id)).size, 200);
  for (const q of all) {
    if (q.kind === "decline") assert.ok(q.says && !q.sql, q.id);
    else for (const sql of [q.sql, ...(q.accept ?? [])]) assert.doesNotThrow(() => guardSql(sql), q.id);
  }
});

test("a ranking is right when labels, values and length match; ties may swap", () => {
  const swapped = [["a/one", 30], ["c/three", 20], ["b/two", 20], ["d/four", 10]]; // prettier-ignore
  assert.equal(rank(swapped), null);
  assert.match(rank([["a/one", 30], ["d/four", 20], ["b/two", 20], ["c/three", 10]]), /d\/four/); // prettier-ignore
  assert.match(rank([["a/one", 31], ["b/two", 20], ["c/three", 20], ["d/four", 10]]), /row 1/); // prettier-ignore
  assert.match(rank(swapped.slice(0, 2)), /at least 4/);
  assert.equal(rank(swapped.slice(0, 2), { limit: 2 }), null);
  assert.match(rank(swapped.slice(0, 3), { limit: 2 }), /asked for 2/);
  assert.equal(rank(swapped, { limit: 1 }), null, "extra rows below a single right answer are fine");
});

test("a number must match, within the tolerance the question allows", () => {
  const scalar = (n, q = {}) => judge({ kind: "scalar", ...q }, answer([{ n }], "", "n"), [[{ value: 200 }]]);
  assert.equal(scalar(200), null);
  assert.match(scalar(201), /expected 200, got 201/);
  assert.equal(scalar(204, { tolerance: 0.03 }), null);
  const share = (n) => judge({ kind: "scalar", percent: true }, answer([{ n }], "", "n"), [[{ value: 12.5 }]]);
  assert.equal(share(12.5), null);
  assert.equal(share(0.125), null, "a fraction is the same share");
  assert.ok(share(13));
});

test("series ignore order, empty periods and the spelling of dates", () => {
  assert.equal(normalLabel("2025-01-01 00:00:00"), normalLabel("2025-01"));
  assert.equal(normalLabel("Monday"), "1");
  const reference = [{ label: "2025-01-01", value: 5 }, { label: "2025-02-01", value: 7 }]; // prettier-ignore
  const set = (data) => judge({ kind: "set" }, answer(data, "m", "n"), [reference]);
  assert.equal(set([{ m: "2025-02", n: 7 }, { m: "2025-03", n: 0 }, { m: "2025-01", n: 5 }]), null); // prettier-ignore
  assert.match(set([{ m: "2025-01", n: 5 }]), /2025-02-01/);
});

test("a comparison may come as one row with a column per repository", () => {
  const reference = [{ label: "facebook/react", value: 9 }, { label: "vuejs/core", value: 4 }]; // prettier-ignore
  const wide = (data) => judge({ kind: "set" }, answer([data], "", ""), [reference]);
  assert.equal(wide({ react_stars: 9, vuejs_core_stars: 4 }), null);
  assert.ok(wide({ react_stars: 4, vuejs_core_stars: 9 }));
});

test("questions outside the data need an answer that says so", () => {
  const decline = (explanation) => judge({ kind: "decline", says: "language" }, { explanation }, []);
  assert.equal(decline("There is no language column; this shows stars."), null);
  assert.ok(decline("Repositories by language."), "naming the subject is not enough");
  assert.ok(decline("Most starred repositories."));
});

test("failed and empty answers are wrong, and any accepted reading is right", () => {
  assert.match(judge({ kind: "scalar" }, { error: "boom" }, [[]]), /boom/);
  assert.equal(judge({ kind: "scalar" }, answer([], "", "n"), [[]]), "no rows");
  const two = [[{ value: 1 }], [{ value: 2 }]];
  assert.equal(judge({ kind: "scalar" }, answer([{ n: 2 }], "", "n"), two), null);
});
