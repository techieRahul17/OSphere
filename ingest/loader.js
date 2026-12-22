// Loads GH Archive hours into ClickHouse, exactly once per hour.
//
// Each hour moves through ingest_log as: started -> done. A run that dies between the two leaves "started",
// and the next run deletes that hour's partial rows before loading it again. Replaying a done hour does the same.
// Hours GH Archive has not published are left out of the log, so they show up as gaps until they load.
import { fileTime, hourRange, missingHours, spans } from "./hours.js";
import { toRow } from "./transform.js";
import { archiveUrl, readArchive, NotPublishedError, DEFAULT_ARCHIVE_URL } from "./source.js";

/** Every table that holds an hour's data. The rollups are filled by materialized views, which do not see deletes. */
export const HOUR_TABLES = Object.freeze(["github_events", "repo_daily", "actor_daily"]);

export const INSERT_SETTINGS = Object.freeze({ input_format_skip_unknown_fields: 1 });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Latest status of each hour in [from, to), as Map<file_time, status>. */
export async function hourStatuses(writer, from, to) {
  // Aliases must not reuse column names: ClickHouse would then read the alias in WHERE and inside argMax.
  const rows = await writer.select(
    `SELECT toString(hour) AS hour_text, argMax(status, at) AS latest_status
     FROM ingest_log
     WHERE hour >= {from:DateTime} AND hour < {to:DateTime}
     GROUP BY hour`,
    { from: fileTime(from), to: fileTime(to) }
  );
  return new Map(rows.map((r) => [r.hour_text, r.latest_status]));
}

/**
 * Loads one hour.
 * @returns {Promise<{ hour: string, status: "done" | "skipped" | "unpublished", rows?: number, skipped?: number }>}
 */
export async function loadHour(
  hour,
  { writer, archive = DEFAULT_ARCHIVE_URL, replay = false, batchRows = 50_000, fetch }
) {
  const ft = fileTime(hour);
  const status = (await hourStatuses(writer, hour, new Date(hour.getTime() + 3_600_000))).get(ft);
  if (status === "done" && !replay) return { hour: ft, status: "skipped" };

  const url = archiveUrl(archive, hour);
  const events = readArchive(url, fetch ? { fetch } : {});
  // Read the first record before touching the table, so an unpublished hour changes nothing.
  let first;
  try {
    first = await events.next();
  } catch (err) {
    if (err instanceof NotPublishedError) return { hour: ft, status: "unpublished" };
    throw err;
  }

  if (status) {
    // An earlier attempt (or a done hour being replayed) may have left rows behind.
    // A mutation rather than a lightweight DELETE, which tables with projections do not allow. It runs rarely.
    for (const table of HOUR_TABLES) {
      await writer.exec(`ALTER TABLE ${table} DELETE WHERE file_time = {ft:DateTime}`, {
        params: { ft },
        settings: { mutations_sync: 2 },
      });
    }
  }
  await writer.insert("ingest_log", [logRow(ft, "started", 0, 0, url)]);

  let rows = 0;
  let skipped = 0;
  let batch = [];
  const flush = async () => {
    await writer.insert("github_events", batch, INSERT_SETTINGS);
    rows += batch.length;
    batch = [];
  };
  for (let item = first; !item.done; item = await events.next()) {
    const row = item.value.event ? toRow(item.value.event, ft) : null;
    if (!row) skipped++;
    else {
      batch.push(row);
      if (batch.length >= batchRows) await flush();
    }
  }
  if (batch.length) await flush();

  await writer.insert("ingest_log", [logRow(ft, "done", rows, skipped, url)]);
  return { hour: ft, status: "done", rows, skipped };
}

/**
 * Loads every hour in [from, to) in order, retrying failures with backoff.
 * Stops at the first hour that keeps failing, so the log never has a done hour after an unexplained hole.
 * @returns {Promise<{ results: object[], failed: { hour: string, error: string } | null }>}
 */
export async function loadRange(from, to, { retries = 3, backoffMs = 5_000, onHour = () => {}, ...options }) {
  const results = [];
  for (const hour of hourRange(from, to)) {
    let attempt = 0;
    for (;;) {
      try {
        const result = await loadHour(hour, options);
        results.push(result);
        onHour(result);
        break;
      } catch (err) {
        attempt++;
        if (attempt > retries) return { results, failed: { hour: fileTime(hour), error: err.message } };
        await sleep(backoffMs * 2 ** (attempt - 1));
      }
    }
  }
  return { results, failed: null };
}

/**
 * Hours in [from, to) that are not done, grouped into spans.
 * @returns {Promise<{ missing: Date[], spans: [Date, Date][] }>}
 */
export async function findGaps(writer, from, to) {
  const statuses = await hourStatuses(writer, from, to);
  const done = [...statuses].filter(([, s]) => s === "done").map(([h]) => h);
  const missing = missingHours(from, to, done);
  return { missing, spans: spans(missing) };
}

/** The newest done hour, or null when nothing has been loaded. */
export async function lastDoneHour(writer) {
  const rows = await writer.select(
    `SELECT toString(max(hour)) AS newest_hour, count() AS n FROM (
       SELECT hour FROM ingest_log GROUP BY hour HAVING argMax(status, at) = 'done'
     )`
  );
  return rows[0]?.n > 0 ? rows[0].newest_hour : null;
}

function logRow(hour, status, rows, skipped, source) {
  return { hour, status, rows, skipped, at: new Date().toISOString().slice(0, 23).replace("T", " "), source };
}
