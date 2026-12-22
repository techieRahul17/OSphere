// Decides how to draw an arbitrary result set. Pure function, shared by the Ask and SQL pages and unit-tested.

const NUMERIC = /^(Nullable\()?(U?Int\d+|Float\d+|Decimal)/;
const TEMPORAL = /^(Nullable\()?Date/;

export const isNumericType = (type = "") => NUMERIC.test(type);
export const isTemporalType = (type = "") => TEMPORAL.test(type);

/**
 * @param {Array<Record<string, unknown>>} rows
 * @param {Array<{ name: string, type: string }>} meta
 * @param {{ type?: string, x?: string, y?: string }} hint  model or template suggestion; may be ignored
 * @returns {{ kind: "line" | "bar" | "number" | "table", x?: string, ys?: string[] }}
 */
export function planChart(rows, meta, hint = {}) {
  if (!rows?.length || !meta?.length) return { kind: "table" };
  const typeOf = (name) => meta.find((m) => m.name === name)?.type;
  const cols = meta.map((m) => m.name);
  const numeric = cols.filter((c) => isNumericType(typeOf(c)));

  if (rows.length === 1 && cols.length === 1 && numeric.length === 1) return { kind: "number", ys: numeric };
  if (hint.type === "table" || cols.length < 2) return { kind: "table" };

  const x = cols.includes(hint.x) && hint.x ? hint.x : (cols.find((c) => !isNumericType(typeOf(c))) ?? cols[0]);
  const ys =
    hint.y && cols.includes(hint.y) && hint.y !== x && isNumericType(typeOf(hint.y))
      ? [hint.y]
      : numeric.filter((c) => c !== x).slice(0, 3);
  if (!ys.length) return { kind: "table" };

  const kind = hint.type === "line" || hint.type === "bar" ? hint.type : isTemporalType(typeOf(x)) ? "line" : "bar";
  return { kind, x, ys };
}

const num = (v) => Number(v || 0).toLocaleString("en-US");
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/**
 * A one-sentence text alternative for a chart, used as its accessible name.
 * @param {"line" | "bar" | "stars" | "heatmap" | "donut"} kind
 * @param {object} data  line/bar: { x, series: [{ name, data }] }; stars: points; heatmap: cells; donut: [{ name, value }]
 */
export function describeChart(kind, data) {
  if (kind === "stars") {
    if (!data?.length) return "Star history: no stars yet.";
    const best = data.reduce((a, b) => (b.stars > a.stars ? b : a));
    return `Star history from ${data[0].month.slice(0, 7)} to ${data.at(-1).month.slice(0, 7)}: ${num(data.at(-1).total)} stars in total; the busiest month was ${best.month.slice(0, 7)} with ${num(best.stars)} new stars.`;
  }
  if (kind === "heatmap") {
    if (!data?.length) return "Activity heatmap: no activity.";
    const [hour, day, count] = data.reduce((a, b) => (b[2] > a[2] ? b : a));
    return `Heatmap of activity by weekday and hour in UTC. The busiest slot is ${WEEKDAYS[day]} at ${String(hour).padStart(2, "0")}:00 with ${num(count)} contributions.`;
  }
  if (kind === "donut") {
    const total = (data || []).reduce((s, d) => s + d.value, 0);
    if (!total) return "Breakdown: no data.";
    const parts = data.slice(0, 5).map((d) => `${d.name} ${Math.round((d.value / total) * 100)}%`);
    return `Breakdown: ${parts.join(", ")}.`;
  }
  const x = data?.x || [];
  const series = data?.series || [];
  if (!x.length || !series.length) return "Chart: no data.";
  if (kind === "line") {
    const parts = series.map((s) => {
      const max = Math.max(...s.data.map(Number));
      return `${s.name} ends at ${num(s.data.at(-1))} (peak ${num(max)})`;
    });
    return `Line chart from ${x[0]} to ${x.at(-1)}. ${parts.join("; ")}.`;
  }
  if (series.length === 1) {
    const values = series[0].data.map(Number);
    const i = values.indexOf(Math.max(...values));
    return `Bar chart of ${series[0].name} for ${x.length} items. Highest: ${x[i]} with ${num(values[i])}.`;
  }
  return `Bar chart of ${series.map((s) => s.name).join(", ")} for ${x.length} categories, from ${x[0]} to ${x.at(-1)}.`;
}

const TICKS = [
  [1 / 60, "1 min"],
  [1 / 6, "10 min"],
  [1, "1 hour"],
  [24, "1 day"],
  [168, "1 week"],
  [730, "1 month"],
  [8760, "1 year"],
  [87600, "10 years"],
];

/**
 * A time axis for durations from minutes to years. Values are drawn as log10(hours); the ticks sit at round
 * durations that enclose the data.
 * @param {(number | null)[]} hours
 * @returns {{ min: number, max: number, ticks: { at: number, label: string }[] }}
 */
export function durationAxis(hours) {
  const known = hours.filter((h) => h !== null).map((h) => Math.max(h, TICKS[0][0]));
  const low = Math.min(...known);
  const high = Math.max(...known);
  let first = TICKS.findLastIndex(([h]) => h <= low);
  let last = TICKS.findIndex(([h]) => h >= high);
  if (first < 0) first = 0;
  if (last < 0) last = TICKS.length - 1;
  if (first === last) last = Math.min(last + 1, TICKS.length - 1);
  if (first === last) first--;
  const ticks = TICKS.slice(first, last + 1).map(([h, label]) => ({ at: Math.log10(h), label }));
  return { min: ticks[0].at, max: ticks.at(-1).at, ticks };
}

/** Position of a duration on that axis; null stays a gap in the line. */
export const durationAt = (hours) => (hours === null ? null : Math.log10(Math.max(hours, TICKS[0][0])));

/**
 * Moves cumulative series so that each starts in its own first month with a star. `months` holds first days of
 * months and may skip some; a skipped month repeats the total before it. Shorter histories end with null.
 */
export function alignByAge(months, series) {
  const index = (month) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));
  const aligned = series.map(({ repo, cumulative }) => {
    const start = cumulative.findIndex((v) => v > 0);
    if (start < 0) return { repo, from: null, data: [] };
    const data = [];
    for (let i = start; i < months.length; i++) {
      const age = index(months[i]) - index(months[start]);
      while (data.length < age) data.push(data.at(-1));
      data.push(cumulative[i]);
    }
    return { repo, from: months[start], data };
  });
  const length = Math.max(0, ...aligned.map((s) => s.data.length));
  return {
    x: Array.from({ length }, (_, i) => `Month ${i + 1}`),
    series: aligned.map((s) => ({ ...s, data: [...s.data, ...Array(length - s.data.length).fill(null)] })),
  };
}
