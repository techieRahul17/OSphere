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

const addDays = (day, n) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/**
 * Where to mark source changes on a weekly chart. Closed periods become shaded areas, changes that still last
 * become a line at the week they began. Only changes that affect counts are marked, and only inside the chart.
 * @param {string[]} weeks  Mondays of ISO weeks, ascending ("YYYY-MM-DD")
 * @param {{ from: string, to: string | null, affects: string, title: string }[]} notes
 * @returns {{ areas: { start: string, end: string, label: string }[], lines: { at: string, label: string }[] }}
 */
export function chartMarks(weeks, notes) {
  const areas = [];
  const lines = [];
  if (!weeks.length) return { areas, lines };
  const containing = (day) => weeks.find((w) => w <= day && day < addDays(w, 7));
  for (const note of notes) {
    if (note.affects !== "counts") continue;
    if (note.to) {
      const inside = weeks.filter((w) => addDays(w, 7) > note.from && w < note.to);
      if (inside.length) areas.push({ start: inside[0], end: inside.at(-1), label: note.title });
    } else {
      const at = containing(note.from);
      if (at) lines.push({ at, label: note.title });
    }
  }
  return { areas, lines };
}
