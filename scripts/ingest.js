#!/usr/bin/env node
// Command-line entry point for the GH Archive loader. See docs/ingest.md.
//
//   node scripts/ingest.js latest                       load every hour after the newest loaded one
//   node scripts/ingest.js load --from 2026-02-10 --to 2026-02-11 [--replay]
//   node scripts/ingest.js gaps --from 2026-02-01 --to 2026-03-01
//
// Output is one JSON object per line. Exit codes: 0 success, 1 a load failed or gaps were found,
// 2 bad usage or configuration.
import { parseArgs } from "node:util";
import { createWriter } from "../ingest/writer.js";
import { loadRange, findGaps, lastDoneHour } from "../ingest/loader.js";
import { parseHour, addHours, fileTime } from "../ingest/hours.js";
import { DEFAULT_ARCHIVE_URL } from "../ingest/source.js";

try {
  process.loadEnvFile();
} catch {
  // No .env file: use the environment as it is.
}

const USAGE = `Usage:
  ingest latest [--since YYYY-MM-DD]
  ingest load --from <hour> --to <hour> [--replay]
  ingest gaps --from <hour> --to <hour>

Hours are UTC, written YYYY-MM-DD or YYYY-MM-DDTHH; ranges include --from and exclude --to.`;

function fail(message, code = 2) {
  (code === 0 ? console.log : console.error)(message);
  process.exit(code);
}

const log = (obj) => console.log(JSON.stringify({ t: new Date().toISOString(), ...obj }));

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      from: { type: "string" },
      to: { type: "string" },
      since: { type: "string" },
      replay: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
} catch (err) {
  fail(`${err.message}\n\n${USAGE}`);
}
const { positionals, values } = parsed;
const command = positionals[0];
if (values.help) fail(USAGE, 0);
if (!command) fail(USAGE);
if (!["load", "latest", "gaps"].includes(command)) fail(`Unknown command "${command}".\n\n${USAGE}`);

const env = process.env;
if (!env.OSPHERE_INGEST_URL) fail("Set OSPHERE_INGEST_URL to the ClickHouse HTTP address of your own cluster.");
const writer = createWriter({
  url: env.OSPHERE_INGEST_URL,
  user: env.OSPHERE_INGEST_USER || "default",
  password: env.OSPHERE_INGEST_PASSWORD || "",
  database: env.OSPHERE_INGEST_DATABASE || "osphere",
});
const archive = env.GHARCHIVE_URL || DEFAULT_ARCHIVE_URL;

function hourArg(name) {
  if (!values[name]) fail(`--${name} is required.\n\n${USAGE}`);
  try {
    return parseHour(values[name]);
  } catch (err) {
    return fail(err.message);
  }
}

async function load(from, to) {
  if (from >= to) {
    log({ msg: "Nothing to load: the range is empty.", from: fileTime(from), to: fileTime(to) });
    return 0;
  }
  const { failed, results } = await loadRange(from, to, {
    writer,
    archive,
    replay: values.replay,
    onHour: (r) => log(r),
  });
  const done = results.filter((r) => r.status === "done").length;
  if (failed) {
    log({ msg: "Stopped at an hour that kept failing.", ...failed, loaded: done });
    return 1;
  }
  log({ msg: "Finished.", loaded: done, hours: results.length });
  return 0;
}

async function run() {
  if (command === "load") return load(hourArg("from"), hourArg("to"));
  if (command === "latest") {
    // GH Archive publishes an hour shortly after it ends; stop before the current hour.
    const to = parseHour(new Date());
    const last = await lastDoneHour(writer);
    const from = last ? addHours(parseHour(last), 1) : values.since ? hourArg("since") : addHours(to, -24);
    return load(from, to);
  }
  const { missing, spans } = await findGaps(writer, hourArg("from"), hourArg("to"));
  for (const [start, end] of spans) log({ gap: { from: fileTime(start), to: fileTime(end) } });
  log({ msg: missing.length ? "Gaps found." : "No gaps.", missingHours: missing.length });
  return missing.length ? 1 : 0;
}

let code;
try {
  code = await run();
} catch (err) {
  log({ msg: "Failed.", error: err.message });
  code = 1;
}
process.exit(code);
