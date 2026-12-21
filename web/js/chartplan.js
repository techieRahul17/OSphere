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
