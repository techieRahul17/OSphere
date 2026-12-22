// The activity dial on Explore: one day around a ring, one bar per hour, stacked by event type.
// Pure string and geometry helpers without DOM access; app.js handles pointer and keyboard input.
import { esc, fmt } from "./ui.js";

const SIZE = 440;
const C = SIZE / 2;
export const DIAL = Object.freeze({ size: SIZE, inner: 100, outer: 176, orbit: 188 });
const STEP = 360 / 24;
const GAP = 2.4; // degrees between bars

/** Point at `deg` clockwise from the top, `r` from the centre. */
export function polar(deg, r) {
  const a = ((deg - 90) * Math.PI) / 180;
  return [+(C + r * Math.cos(a)).toFixed(2), +(C + r * Math.sin(a)).toFixed(2)];
}

/** SVG path of a ring sector. */
export function sector(from, to, r0, r1) {
  const large = to - from > 180 ? 1 : 0;
  const [ax, ay] = polar(from, r1);
  const [bx, by] = polar(to, r1);
  const [cx, cy] = polar(to, r0);
  const [dx, dy] = polar(from, r0);
  return `M${ax} ${ay}A${r1} ${r1} 0 ${large} 1 ${bx} ${by}L${cx} ${cy}A${r0} ${r0} 0 ${large} 0 ${dx} ${dy}Z`;
}

/**
 * Groups the pulse series by clock hour.
 * @param {{ t: string, type: string, c: number }[]} series
 * @param {[string, string, string][]} types  [event type, label, color], inner to outer
 * @returns {{ hours: { hour: number, total: number, values: number[] }[], totals: number[], total: number }}
 */
export function dialData(series, types) {
  const index = new Map(types.map(([type], i) => [type, i]));
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, total: 0, values: types.map(() => 0) }));
  for (const row of series) {
    const i = index.get(row.type);
    const h = hours[Number(row.t.slice(11, 13))];
    if (i === undefined || !h) continue;
    h.values[i] += Number(row.c) || 0;
    h.total += Number(row.c) || 0;
  }
  const totals = types.map((_, i) => hours.reduce((s, h) => s + h.values[i], 0));
  return { hours, totals, total: totals.reduce((a, b) => a + b, 0) };
}

const two = (n) => String(n).padStart(2, "0");
export const hourLabel = (h) => `${two(h)}:00 to ${two((h + 1) % 24)}:00 UTC`;

/** What a screen reader hears for the selected hour, or for the whole day when `hour` is null. */
export function dialText(data, hour, types) {
  const total = hour === null ? data.total : data.hours[hour].total;
  const values = hour === null ? data.totals : data.hours[hour].values;
  const parts = types.map(([, label], i) => `${label} ${fmt(values[i])}`).join(", ");
  return `${hour === null ? "All 24 hours" : hourLabel(hour)}: ${fmt(total)} events. ${parts}.`;
}

export function dialSvg(data, types) {
  const max = Math.max(1, ...data.hours.map((h) => h.total));
  const span = DIAL.outer - DIAL.inner;
  const bars = data.hours
    .map((h) => {
      const from = h.hour * STEP + GAP / 2;
      const to = (h.hour + 1) * STEP - GAP / 2;
      let r = DIAL.inner;
      const arcs = h.values
        .map((v, i) => {
          if (!v) return "";
          const r1 = r + (v / max) * span;
          const path = `<path d="${sector(from, to, +r.toFixed(2), +r1.toFixed(2))}" fill="${esc(types[i][2])}"/>`;
          r = r1;
          return path;
        })
        .join("");
      const hit = sector(h.hour * STEP, (h.hour + 1) * STEP, DIAL.inner - 14, DIAL.orbit + 8);
      return `<g class="dial-hour" data-h="${h.hour}" style="animation-delay:${h.hour * 18}ms">${arcs}<path class="dial-hit" d="${hit}"/></g>`;
    })
    .join("");
  const labels = [0, 6, 12, 18]
    .map((h) => {
      const [x, y] = polar(h * STEP, DIAL.orbit + 18);
      return `<text x="${x}" y="${y}">${two(h)}</text>`;
    })
    .join("");
  const [mx, my] = polar(STEP / 2, DIAL.orbit);
  return `<svg viewBox="0 0 ${SIZE} ${SIZE}" aria-hidden="true" focusable="false">
    <circle class="dial-ring" cx="${C}" cy="${C}" r="${DIAL.orbit}"/><circle class="dial-ring" cx="${C}" cy="${C}" r="${DIAL.inner - 2}"/>
    ${bars}<g class="dial-labels">${labels}</g><circle class="dial-body" cx="${mx}" cy="${my}" r="5"/></svg>`;
}
