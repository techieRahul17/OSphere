// Checks that GH Archive's newest published hour still fits the loader's transform.
// A new payload format shows up here as rejected or malformed events before it reaches a cluster.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readArchive, archiveUrl, NotPublishedError, DEFAULT_ARCHIVE_URL } from "../../ingest/source.js";
import { toRow } from "../../ingest/transform.js";
import { parseHour, addHours, fileTime } from "../../ingest/hours.js";

test("the newest GH Archive hour transforms cleanly", { timeout: 300_000 }, async () => {
  const now = parseHour(new Date());
  for (const back of [2, 3, 4, 5, 6]) {
    const hour = addHours(now, -back);
    let rows = 0;
    let rejected = 0;
    let mergedPullRequests = 0;
    try {
      for await (const item of readArchive(archiveUrl(DEFAULT_ARCHIVE_URL, hour))) {
        const row = item.event ? toRow(item.event, fileTime(hour)) : null;
        if (!row) rejected++;
        else {
          rows++;
          if (row.event_type === "PullRequestEvent" && row.merged) mergedPullRequests++;
        }
      }
    } catch (err) {
      if (err instanceof NotPublishedError) continue;
      throw err;
    }
    // GitHub's public feed has carried far fewer events since October 2026 (docs/data-notes.md): a few thousand an hour.
    assert.ok(rows > 1_000, `${fileTime(hour)}: only ${rows} events`);
    assert.ok(
      rejected / (rows + rejected) < 0.001,
      `${fileTime(hour)}: ${rejected} of ${rows + rejected} events rejected`
    );
    assert.ok(mergedPullRequests > 10, `${fileTime(hour)}: only ${mergedPullRequests} merged pull requests`);
    return;
  }
  assert.fail("GH Archive has published none of the last six hours.");
});
