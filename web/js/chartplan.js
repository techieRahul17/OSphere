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
