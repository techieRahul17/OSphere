// Known limits of the source data that change how a chart should be read. Kept in step with
// server/queries.js and docs/data-notes.md; a unit test checks that the dates agree.

/** Days without any merge signal in GH Archive, as [from, to). */
export const MERGE_GAP = Object.freeze({ from: "2025-10-09", to: "2025-12-02" });

/**
 * A caption for monthly pull request charts whose range touches the gap, or "" when it does not.
 * @param {string[]} months  "YYYY-MM" or "YYYY-MM-DD" strings
 */
export function mergeGapNote(months) {
  const gapFrom = MERGE_GAP.from.slice(0, 7);
  const gapTo = "2025-12"; // the month that contains the last gap day
  const touches = months.some((m) => m.slice(0, 7) >= gapFrom && m.slice(0, 7) <= gapTo);
  return touches
    ? "GH Archive has no merge data from 9 October to 1 December 2025, so merged counts for those months are low or zero."
    : "";
}
