import { test } from "node:test";
import assert from "node:assert/strict";
import {
  esc,
  errorBlock,
  fmt,
  compact,
  bytes,
  pct,
  date,
  lastIncludedDay,
  ownerOf,
  repoHref,
  devHref,
  avatar,
  repoName,
  sparkline,
  repoFacts,
  duration,
  busFactorHeadline,
  healthMeasure,
  healthPanel,
  peersPanel,
  releaseHeadline,
  releaseTable,
  starAccountsHeadline,
  healthScale,
  lifecycleHeadline,
  lifecycleSample,
  figure,
  miniMarkdown,
  highlightSql,
} from "../../web/js/ui.js";

const XSS = `<img src=x onerror="alert(1)">'&`;

test("esc neutralises every HTML metacharacter", () => {
  assert.equal(esc(XSS), "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&#39;&amp;");
  assert.equal(esc(null), "");
  assert.equal(esc(0), "0");
});

test("number formatting", () => {
  assert.equal(fmt(1234567), "1,234,567");
  assert.equal(fmt(undefined), "0");
  assert.equal(compact(999), "999");
  assert.equal(compact(9999), "9,999");
  assert.equal(compact(12_345), "12.3K");
  assert.equal(compact(2_000_000), "2M");
  assert.equal(compact(11_200_000_000), "11.2B");
  assert.equal(compact(-15_000), "-15K");
  assert.equal(bytes(512), "512 B");
  assert.equal(bytes(1536), "1.5 KB");
  assert.equal(bytes(48_000_000), "46 MB");
  assert.equal(pct(1, 3), 33);
  assert.equal(pct(1, 0), null);
});

test("dates are formatted in UTC", () => {
  assert.equal(date("2026-02-28 23:30:00"), "28 Feb 2026");
  assert.equal(date(""), "");
  assert.equal(date("not a date"), "");
  assert.equal(lastIncludedDay("2026-03-01 00:00:00"), "28 Feb 2026");
  assert.equal(lastIncludedDay("garbage"), "");
});

test("links encode names safely", () => {
  assert.equal(ownerOf("facebook/react"), "facebook");
  assert.equal(repoHref("facebook/react"), "#/repo/facebook/react");
  assert.equal(repoHref("a b/c?d"), "#/repo/a%20b/c%3Fd");
  assert.equal(devHref("user#1"), "#/dev/user%231");
});

test("avatar and repoName escape untrusted names", () => {
  const html = avatar(`"><script>x</script>`) + repoName(`<b>/<i>`);
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("'<b>'"));
  assert.match(avatar("torvalds"), /data-initial="T"/);
  assert.match(avatar("-x"), /data-initial="\?"/);
});

test("figure escapes its label and keeps the raw value for counting", () => {
  const html = figure(XSS, 1234, { star: true });
  assert.ok(!html.includes("<img"));
  assert.match(html, /data-count="1234"/);
  assert.match(html, /class="figure star"/);
});

test("sparkline draws one point per value and handles flat or empty input", () => {
  const svg = sparkline([0, 5, 10]);
  const line = svg.match(/<path d="([^"]+)" fill="none"/)[1];
  assert.equal(line.match(/[ML]/g).length, 3);
  assert.ok(svg.includes(`class="spark-area" d="${line}`), "the filled area follows the line");
  assert.doesNotThrow(() => sparkline([0, 0, 0]));
  assert.equal(sparkline([]), "");
  assert.equal(sparkline(undefined), "");
});

test("miniMarkdown renders bold, code, lists and paragraphs", () => {
  assert.equal(miniMarkdown("**Momentum.** fast"), "<p><strong>Momentum.</strong> fast</p>");
  assert.equal(miniMarkdown("a\n\nb"), "<p>a</p><p>b</p>");
  assert.equal(miniMarkdown("- one\n- `two`"), "<ul><li>one</li><li><code>two</code></li></ul>");
  assert.equal(miniMarkdown("line1\nline2"), "<p>line1<br>line2</p>");
});

test("miniMarkdown never emits markup from its input", () => {
  const out = miniMarkdown(`**${XSS}**\n\n- <script>alert(1)</script>`);
  assert.ok(!/<img|<script/i.test(out));
});

test("highlightSql colours keywords, strings and numbers without breaking escaping", () => {
  const out = highlightSql("SELECT count() FROM t WHERE name = 'SELECT <x>' LIMIT 10");
  assert.match(out, /<span class="tok-kw">SELECT<\/span> count\(\)/);
  assert.match(out, /<span class="tok-str">&#39;SELECT &lt;x&gt;&#39;<\/span>/);
  assert.match(out, /<span class="tok-num">10<\/span>/);
  assert.equal((out.match(/tok-kw">SELECT/g) || []).length, 1, "keywords inside strings stay plain");
  assert.ok(!highlightSql("SELECT '<script>'").includes("<script>"));
});

test("highlightSql leaves HTML entities intact", () => {
  assert.ok(highlightSql("SELECT 'a&b'").includes("&amp;"));
  assert.ok(!highlightSql("SELECT '&#39;'").includes('tok-num">39'));
});

test("errorBlock escapes the message and adds a retry button only when asked", () => {
  const plain = errorBlock("<b>down</b>");
  assert.match(plain, /role="alert"/);
  assert.match(plain, /&lt;b&gt;down&lt;\/b&gt;/);
  assert.doesNotMatch(plain, /data-retry/);
  assert.match(
    errorBlock("down", { retry: true }),
    /<button type="button" class="btn small" data-retry>Try again<\/button>/
  );
});

test("repository facts escape GitHub's text, name a new address and disappear without data", () => {
  const metadata = {
    full_name: "react/react",
    description: "<img src=x>",
    language: null,
    topics: ["a<b"],
    license: null,
    owner_type: "organization",
    archived: true,
    stars: 240000,
    forks: 1,
    open_issues_and_prs: 900,
  };
  const html = repoFacts({ repo: "facebook/react", as_of: "2026-12-22T10:00:00.000Z", metadata });
  assert.ok(html.includes("&lt;img src=x&gt;") && html.includes("a&lt;b") && !html.includes("<img"));
  assert.ok(html.includes("Archived") && html.includes("Now at react/react"));
  assert.ok(html.includes("240,000 stars on GitHub on 22 Dec 2026"));
  assert.doesNotMatch(html, /null/);
  assert.doesNotMatch(repoFacts({ repo: "React/React", as_of: "2026-12-22", metadata }), /Now at/);
  assert.equal(repoFacts({ repo: "a/b", as_of: null, metadata: null }), "");
});

test("durations use the largest unit that reads well", () => {
  const cases = [
    [0, "1 minute"],
    [0.4, "24 minutes"],
    [1, "1 hour"],
    [3.44, "3.4 hours"],
    [30, "30 hours"],
    [200, "8 days"],
    [24 * 30, "4 weeks"],
    [2163, "3 months"],
    [24 * 730, "2 years"],
  ];
  for (const [hours, text] of cases) assert.equal(duration(hours), text);
});

test("lifecycle text states its sample and stays empty without a yearly median", () => {
  const year = { merged: 860, merge_sample: 214, merge_p50_hours: 14.3, merge_p90_hours: 160, review_p50_hours: null };
  assert.match(lifecycleHeadline(year, "merge"), /14 hours<\/strong> median .* 90% within 7 days/);
  assert.equal(lifecycleHeadline(year, "review"), "");
  assert.match(lifecycleSample(year, "merge"), /214 of 860 merged pull requests/);
});

test("the bus factor headline counts people and compares with a year earlier when it can", () => {
  const points = (before, now) =>
    Array.from({ length: 24 }, (_, i) => ({ bus_factor: i === 11 ? before : i === 23 ? now : 9 }));
  assert.match(busFactorHeadline(points(5, 2)), /2 people<\/strong> .* in 12 months, 5 a year earlier/);
  assert.match(busFactorHeadline(points(1, 1)), /1 person<\/strong> .*, the same as a year earlier/);
  assert.match(busFactorHeadline(points(null, 3)), /in 12 months<\/p>/);
  assert.equal(busFactorHeadline(points(5, null)), "");
});

test("the health panel explains each part, and why a score or a part is missing", () => {
  const inputs = {
    review_hours: 5.7,
    merged_rated: 9,
    people: 1,
    people_before: 12,
    merged: 40,
    bus_factor: 1,
    release_days: 1,
  };
  const part = (id, value, score, sample, min_sample, zero, full) => ({
    id,
    value,
    score,
    sample,
    min_sample,
    zero,
    full,
  });
  const parts = [
    part("review", 5.7, 57, 526, 20, 60, 1),
    part("merge_rate", null, null, 9, 20, 0.7, 0.97),
    part("growth", 0.08, 0, 12, 10, 0.4, 1.2),
    part("bus_factor", 1, 0, 40, 20, 1, 5),
    part("releases", 1, 0, 1, 1, 1, 36),
  ];
  assert.deepEqual(
    parts.map((p) => healthMeasure(p, inputs)),
    [
      "First review after 5.7 hours, median of 526 pull requests",
      "Needs 20 finished pull requests, has 9",
      "1 pull request author, 12 in the year before",
      "1 person opened half of the merged pull requests",
      "Releases on 1 day",
    ]
  );
  assert.equal(healthMeasure({ id: "releases", value: null }, inputs), "No releases published on GitHub in two years");
  assert.equal(healthScale(parts[0]), "0 at 60 hours, 100 at 1 hour");
  assert.equal(healthScale(parts[2]), "0 at 40% of the year before, 100 at 120% of the year before");

  const base = { parts, inputs, sql: "SELECT '<b>'", reason: null };
  const html = healthPanel({ ...base, score: 14 }, "https://example.test/doc");
  assert.match(html, /<strong>14<\/strong> out of 100, from 4 of 5 parts/);
  assert.match(html, /Not counted/);
  assert.ok(!html.includes("'<b>'"));
  assert.match(
    healthPanel({ ...base, score: null, reason: "few_merges" }, ""),
    /^<p class="empty">No score: 40 merged/
  );
  assert.match(healthPanel({ ...base, score: null, reason: "few_parts" }, ""), /only 4 of 5 parts/);
});

test("the star accounts headline names unusual months and never calls stars fake", () => {
  const month = (m, share, unusual) => ({ month: m, share, unusual, stars: 350 });
  const html = starAccountsHeadline({
    share: 0.42,
    github_share: 0.05,
    points: [month("2026-01-01", 0.6, true), month("2026-02-01", 0.05, false)],
  });
  assert.match(html, /<strong>42%<\/strong> .* Across GitHub it is 5%/);
  assert.match(html, /Far above the usual level in Jan 2026 \(60% of 350 stars\)\./);
  assert.doesNotMatch(html, /fake|bought|fraud/i);
  const many = [0.3, 0.7, 0.4, 0.5].map((share, i) => month(`2025-0${i + 5}-01`, share, true));
  assert.match(
    starAccountsHeadline({ share: 0.4, github_share: 0.05, points: many }),
    /in 4 of 4 months, most of all Jun 2025 \(70% of 350 stars\)/
  );
  const calm = starAccountsHeadline({ share: 0.004, github_share: 0.05, points: [month("2026-02-01", 0.004, false)] });
  assert.match(calm, /<strong>under 1%<\/strong>/);
  assert.match(calm, /No month is far above the usual level/);
});

test("release texts give the rhythm, the last release and unknown counts", () => {
  const release = {
    day: "2026-02-10",
    tags: ["v2", "<b>"],
    tag_count: 5,
    days_since_previous: 8,
    merged_since_previous: null,
  };
  const d = { median_days_between: 21.5, releases: [release], only_prereleases: false, end: "2026-03-01 00:00:00" };
  assert.match(
    releaseHeadline(d),
    /<strong>22 days<\/strong> between releases by the median, the latest 19 days before/
  );
  assert.match(releaseHeadline({ ...d, median_days_between: 1 }), /<strong>1 day<\/strong> between/);
  assert.match(
    releaseHeadline({ ...d, median_days_between: null, only_prereleases: true }),
    /1 pre-release day<\/strong> in 24 months/
  );
  const table = releaseTable([release]);
  assert.match(table, /v2, &lt;b&gt; and 3 more/);
  assert.match(table, /10 Feb 2026/);
  assert.match(table, /Not known/);
});

test("the peers panel names its group, or says why there is no ranking", () => {
  const peers = { count: 300, stars_min: 4100, stars_max: 9800, year_min: 2019, year_max: 2022 };
  const html = peersPanel({ stars: 6000, peers, metrics: [{ id: "prs", value: 1200, median: 40.5, percentile: 97 }] });
  assert.match(html, /Pull requests opened.*1,200.*41.*97%/s);
  assert.match(
    html,
    /300 repositories nearest in stars and age: 4,100 to 9,800 stars, first starred from 2019 to 2022/
  );
  assert.match(peersPanel({ stars: 12, peers: null, metrics: [] }), /starts at 50 stars, and this repository has 12/);
  assert.match(peersPanel({ stars: 900, peers: null, metrics: [] }), /No repository is close enough/);
});
