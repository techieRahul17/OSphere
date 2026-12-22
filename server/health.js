// The health score: five parts, each placed on a fixed scale from 0 to 100, averaged with equal weight.
// Pure functions, no database access. The scales and the reasons for them are in docs/health-score.md.

/**
 * `zero` and `full` are the values that score 0 and 100. They are the 10th and 90th percentiles of a reference
 * group of active repositories, rounded (scripts/measure-health-scales.js), so a typical repository scores near 50.
 * `min` is the smallest sample that gives a score.
 */
export const HEALTH_PARTS = Object.freeze([
  { id: "review", scale: "log", zero: 60, full: 1, min: 20 },
  { id: "merge_rate", scale: "linear", zero: 0.7, full: 0.97, min: 20 },
  { id: "growth", scale: "linear", zero: 0.4, full: 1.2, min: 10 },
  { id: "bus_factor", scale: "log", zero: 1, full: 5, min: 20 },
  { id: "releases", scale: "log", zero: 1, full: 36, min: 1 },
]);

/** With fewer parts than this there is no score: one or two parts do not describe a project. */
export const MIN_HEALTH_PARTS = 3;

/**
 * Fewer merged pull requests than this in a year, and there is no score either. The scales describe projects that
 * work through pull requests; a mirror such as torvalds/linux takes its changes elsewhere and would score near 0.
 */
export const MIN_HEALTH_MERGED = 20;

/** Where `value` falls between `zero` and `full`, as a whole number from 0 to 100. */
export function scaleScore(value, { scale, zero, full }) {
  let position;
  if (scale === "log") {
    if (value <= 0) return full > zero ? 0 : 100;
    position = Math.log(value / zero) / Math.log(full / zero);
  } else position = (value - zero) / (full - zero);
  return Math.round(Math.min(1, Math.max(0, position)) * 100);
}

/** Value and sample of each part, from one row of HEALTH_INPUTS. */
function measure(id, i) {
  if (id === "review") return [i.review_hours, i.reviewed];
  if (id === "merge_rate") return [i.merged_rated / (i.merged_rated + i.closed_rated), i.merged_rated + i.closed_rated];
  if (id === "growth") return [i.people / i.people_before, i.people_before];
  if (id === "bus_factor") return [i.bus_factor, i.merged];
  return [i.release_days, i.release_days + i.release_days_before];
}

/**
 * The score and its parts. A part without enough data is null and left out of the average, never counted as 0.
 * `reason` says why there is no score: "few_merges" or "few_parts".
 */
export function healthScore(inputs) {
  const eligible = inputs.merged >= MIN_HEALTH_MERGED;
  const parts = HEALTH_PARTS.map(({ id, scale, zero, full, min }) => {
    const [value, sample] = measure(id, inputs);
    const enough = sample >= min;
    return {
      id,
      value: enough ? Number(value.toFixed(3)) : null,
      score: enough && eligible ? scaleScore(value, { scale, zero, full }) : null,
      sample,
      min_sample: min,
      scale,
      zero,
      full,
    };
  });
  const scored = parts.filter((p) => p.score !== null);
  const reason = !eligible ? "few_merges" : scored.length < MIN_HEALTH_PARTS ? "few_parts" : null;
  const score = reason ? null : Math.round(scored.reduce((sum, p) => sum + p.score, 0) / scored.length);
  return { score, reason, parts };
}
