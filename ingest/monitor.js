// Coverage monitor: is a day's data as complete as the days before it?
// Compares each event type's daily count with its median over the previous 28 days. A median ignores the odd
// holiday or outage in the baseline; comparing per type catches a drop that pushes would otherwise hide.
import { fileTime, addHours } from "./hours.js";

export const BASELINE_DAYS = 28;
/** A type is flagged when its count falls below this share of its baseline. */
export const MIN_RATIO = 0.5;
/** Types rarer than this per day swing too much to judge. */
export const MIN_BASELINE = 500;
/** Fewer baseline days than this cannot support a verdict. */
export const MIN_BASELINE_DAYS = 14;

export function median(values) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Judges one day.
 * @param {{ day: string, type: string, events: number }[]} rows  the day and the days before it; absent means zero
 * @param {string} day  "YYYY-MM-DD"
 * @returns {{ day: string, status: "ok" | "low" | "unknown", baselineDays: number,
 *   types: { type: string, events: number, baseline: number, ratio: number, low: boolean }[] }}
 */
export function judgeDay(rows, day, { minRatio = MIN_RATIO, minBaseline = MIN_BASELINE } = {}) {
  const before = [...new Set(rows.filter((r) => r.day < day).map((r) => r.day))];
  const counts = new Map(rows.map((r) => [`${r.day} ${r.type}`, Number(r.events)]));
  const count = (d, type) => counts.get(`${d} ${type}`) ?? 0;
  const types = [...new Set(rows.map((r) => r.type))]
    .map((type) => {
      const baseline = median(before.map((d) => count(d, type)));
      const events = count(day, type);
      const ratio = baseline ? Number((events / baseline).toFixed(3)) : 0;
      return { type, events, baseline, ratio, low: baseline >= minBaseline && ratio < minRatio };
    })
    .filter((t) => t.baseline >= minBaseline)
    .sort((a, b) => a.ratio - b.ratio);
  const enough = before.length >= MIN_BASELINE_DAYS && types.length > 0;
  const status = !enough ? "unknown" : types.some((t) => t.low) ? "low" : "ok";
  return { day, status, baselineDays: before.length, types };
}

/** Reads the counts for `day` (a Date at midnight UTC) and its baseline, and judges the day. */
export async function checkCoverage(writer, day, options) {
  const rows = await writer.select(
    `SELECT toString(toDate(created_at)) AS day, toString(event_type) AS type, count() AS events
     FROM github_events
     WHERE created_at >= {from:DateTime} AND created_at < {to:DateTime}
     GROUP BY day, type`,
    { from: fileTime(addHours(day, -24 * BASELINE_DAYS)), to: fileTime(addHours(day, 24)) }
  );
  return judgeDay(rows, fileTime(day).slice(0, 10), options);
}
