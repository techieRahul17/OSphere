// Decides whether an answer is right by comparing results, never SQL text. Pure functions, no I/O.

const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const isNumber = (v) => v !== null && v !== "" && typeof v !== "boolean" && Number.isFinite(Number(v));

/** One spelling per label: "2025-01-01 00:00:00", "2025-01-01" and "2025-01" are the same month. */
export function normalLabel(value) {
  const s = String(value).trim().replace(/^@/, "").toLowerCase();
  const weekday = WEEKDAYS.findIndex((d) => s === d || s === d.slice(0, 3));
  if (weekday >= 0) return String(weekday + 1);
  return s.replace(/[T ]00:00:00(\.0+)?Z?$/i, "").replace(/^(\d{4}-\d{2})$/, "$1-01");
}

const close = (a, b, tolerance = 0) => Math.abs(a - b) <= Math.max(Math.abs(b) * tolerance, 1e-6);

/** The label and value columns of an answer: the ones its chart names, or the only candidates. */
export function answerColumns(rows, chart) {
  const names = Object.keys(rows[0]);
  const value =
    names.includes(chart?.y) && isNumber(rows[0][chart.y])
      ? chart.y
      : names.findLast((n) => n !== chart?.x && isNumber(rows[0][n]));
  const label = names.includes(chart?.x) && chart.x !== value ? chart.x : names.find((n) => n !== value);
  return { label, value };
}

const pairs = (rows, chart) => {
  const { label, value } = answerColumns(rows, chart);
  return rows.map((r) => ({ label: normalLabel(r[label]), value: Number(r[value]) }));
};

function scalar(q, rows, chart, reference) {
  if (rows.length !== 1) return `expected one row, got ${rows.length}`;
  const got = Number(rows[0][answerColumns(rows, chart).value]);
  const want = Number(reference[0].value);
  if (close(got, want, q.tolerance) || (q.percent && close(got * 100, want, q.tolerance ?? 0.001))) return null;
  if (q.percent && close(got, want, 0.005)) return null; // rounded to a decimal or two
  return `expected ${want}, got ${got}`;
}

function rank(q, rows, chart, reference) {
  const got = pairs(rows, chart);
  const want = reference.map((r) => ({ label: normalLabel(r.label), value: Number(r.value) }));
  const needed = Math.min(q.limit ?? 5, want.length);
  if (got.length < needed) return `expected at least ${needed} rows, got ${got.length}`;
  if (q.limit > 1 && got.length > q.limit) return `asked for ${q.limit}, got ${got.length} rows`;
  const values = new Map(want.map((r) => [r.label, r.value]));
  // Only the first row matters when one was asked for; ties may come in any order.
  for (const [i, row] of got.slice(0, q.limit === 1 ? 1 : want.length).entries()) {
    if (!close(row.value, want[i].value, q.tolerance))
      return `row ${i + 1}: expected ${want[i].value}, got ${row.value}`;
    const known = values.get(row.label) ?? want.at(-1).value;
    if (!close(row.value, known, q.tolerance)) return `row ${i + 1}: ${row.label} has ${known}, got ${row.value}`;
  }
  return null;
}

/** "Compare a/x and b/y" may come back as one row with a column per repository. */
function unpivot(rows, reference) {
  if (rows.length !== 1 || reference.length < 2) return null;
  const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const columns = Object.keys(rows[0]);
  const found = reference.map(({ label }) => {
    const [owner, name] = String(label).split("/");
    const column = name && columns.find((c) => plain(c).includes(plain(name)) || plain(c).includes(plain(owner)));
    return column && { label: normalLabel(label), value: Number(rows[0][column]) };
  });
  return found.every(Boolean) ? found : null;
}

function set(q, rows, chart, reference) {
  const got = new Map((unpivot(rows, reference) ?? pairs(rows, chart)).map((r) => [r.label, r.value]));
  const want = new Map(reference.map((r) => [normalLabel(r.label), Number(r.value)]));
  for (const label of new Set([...want.keys(), ...got.keys()])) {
    const [a, b] = [got.get(label) ?? 0, want.get(label) ?? 0]; // a period without events may be listed or left out
    if (!close(a, b, q.tolerance)) return `${label}: expected ${b}, got ${a}`;
  }
  return null;
}

/** True when the text says that the data does not hold what was asked. */
export const declines = (text, says) =>
  /\b(no|not|cannot|can't|doesn't|does not|isn't|without|unavailable|lacks?)\b/i.test(text) &&
  new RegExp(says, "i").test(text);

/**
 * Compares an answer with its reference result(s).
 * @returns {string | null} what is wrong, or null when the answer is right
 */
export function judge(question, answer, references) {
  if (question.kind === "decline")
    return declines(`${answer.explanation} ${answer.notice ?? ""}`, question.says)
      ? null
      : "does not say that the data lacks this";
  if (answer.error) return `the query failed: ${answer.error.slice(0, 160)}`;
  const rows = answer.result?.data ?? [];
  if (!rows.length) return "no rows";
  if (!answerColumns(rows, answer.chart).value) return "no numeric column";
  const check = { scalar, rank, set }[question.kind];
  const problems = references.map((r) => check(question, rows, answer.chart, r));
  return problems.includes(null) ? null : problems[0];
}
