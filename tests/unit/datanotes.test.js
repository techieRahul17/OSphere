import { test } from "node:test";
import assert from "node:assert/strict";
import { MERGE_GAP, mergeGapNote } from "../../web/js/datanotes.js";
import { MERGE_GAP as SERVER_GAP } from "../../server/queries.js";

test("the web and the server agree on the merge gap", () => {
  assert.deepEqual(MERGE_GAP, SERVER_GAP);
});

test("mergeGapNote explains the gap only when a chart covers it", () => {
  assert.match(mergeGapNote(["2025-09", "2025-10", "2025-11"]), /no merge data from 9 October to 1 December 2025/);
  assert.match(mergeGapNote(["2025-12-01"]), /merge data/, "December contains the last gap day");
  assert.equal(mergeGapNote(["2025-08", "2025-09"]), "");
  assert.equal(mergeGapNote(["2026-01", "2026-02"]), "");
  assert.equal(mergeGapNote([]), "");
});
