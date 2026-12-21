// GH Archive publishes one file per UTC hour, named YYYY-MM-DD-H.json.gz with the hour not zero-padded.
// Everything here works on Date objects truncated to the hour, in UTC.

const HOUR_MS = 3_600_000;

/**
 * Parses "2026-02-10T15", "2026-02-10 15:00:00", "2026-02-10" or a Date into the start of that UTC hour.
 * @throws {RangeError} when the input is not a date
 */
export function parseHour(input) {
  let d;
  if (input instanceof Date) d = new Date(input.getTime());
  else {
    const s = String(input).trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2})(?::\d{2}(?::\d{2})?)?)?Z?$/.exec(s);
    if (!m) throw new RangeError(`"${s}" is not a date. Use YYYY-MM-DD or YYYY-MM-DDTHH.`);
    const [, y, mo, day, h = "0"] = m;
    d = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(day), Number(h)));
    if (d.getUTCDate() !== Number(day) || Number(h) > 23) throw new RangeError(`"${s}" is not a valid date and hour.`);
  }
  if (Number.isNaN(d.getTime())) throw new RangeError("Invalid date.");
  return new Date(Math.floor(d.getTime() / HOUR_MS) * HOUR_MS);
}

/** "2026-02-10-15": the GH Archive file name without extension. */
export function archiveName(hour) {
  return `${hour.toISOString().slice(0, 10)}-${hour.getUTCHours()}`;
}

/** "2026-02-10 15:00:00": the hour as a ClickHouse DateTime literal, used as file_time. */
export function fileTime(hour) {
  return hour.toISOString().slice(0, 19).replace("T", " ");
}

/** Every hour in [from, to). */
export function hourRange(from, to) {
  const out = [];
  for (let t = from.getTime(); t < to.getTime(); t += HOUR_MS) out.push(new Date(t));
  return out;
}

/** Hours in [from, to) whose file_time is not in `done`. */
export function missingHours(from, to, done) {
  const have = new Set(done);
  return hourRange(from, to).filter((h) => !have.has(fileTime(h)));
}

/** Groups consecutive hours into [start, endExclusive) spans, for readable gap reports. */
export function spans(hours) {
  const out = [];
  for (const h of hours) {
    const last = out.at(-1);
    if (last && last[1].getTime() === h.getTime()) last[1] = new Date(h.getTime() + HOUR_MS);
    else out.push([h, new Date(h.getTime() + HOUR_MS)]);
  }
  return out;
}

export const addHours = (hour, n) => new Date(hour.getTime() + n * HOUR_MS);
