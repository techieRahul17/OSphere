// Shared UI helpers. Every value that reaches innerHTML goes through esc().
// This module has no top-level DOM access, so it can be imported and tested in Node.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);

export const fmt = (n) => Number(n || 0).toLocaleString("en-US");

export function compact(n) {
  n = Number(n || 0);
  const abs = Math.abs(n);
  const trim = (x) => x.toFixed(1).replace(/\.0$/, "");
  if (abs >= 1e9) return trim(n / 1e9) + "B";
  if (abs >= 1e6) return trim(n / 1e6) + "M";
  if (abs >= 1e4) return trim(n / 1e3) + "K";
  return fmt(n);
}

export function bytes(n) {
  n = Number(n || 0);
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

export const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : null);

/** "2026-02-28 19:03:18" (UTC) -> "28 Feb 2026" */
export function date(s) {
  if (!s) return "";
  const d = new Date(String(s).replace(" ", "T") + "Z");
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** The last day included in a window that ends (exclusively) at `end`. */
export function lastIncludedDay(end) {
  const t = Date.parse(String(end).replace(" ", "T") + "Z");
  return Number.isNaN(t) ? "" : date(new Date(t - 1000).toISOString().slice(0, 19).replace("T", " "));
}

export const ownerOf = (repo) => String(repo).split("/")[0];

export function repoHref(repo) {
  const [o, n] = String(repo).split("/");
  return `#/repo/${encodeURIComponent(o)}/${encodeURIComponent(n ?? "")}`;
}
export const devHref = (login) => `#/dev/${encodeURIComponent(login)}`;

/** GitHub avatar. A broken image is swapped for an initial by the listener in installAvatarFallback(). */
export function avatar(login, cls = "") {
  const initial = /^[A-Za-z0-9]/.test(String(login)) ? String(login)[0].toUpperCase() : "?";
  return `<img class="avatar ${esc(cls)}" loading="lazy" alt="" data-initial="${initial}" src="https://github.com/${encodeURIComponent(login)}.png?size=64" />`;
}

export function installAvatarFallback(root = document) {
  root.addEventListener(
    "error",
    (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || !img.classList.contains("avatar")) return;
      const span = document.createElement("span");
      span.className = img.className;
      span.textContent = img.dataset.initial || "?";
      img.replaceWith(span);
    },
    true
  );
}

export function repoName(repo) {
  const [o, n] = String(repo).split("/");
  return `<span class="who">${avatar(o)}<span class="name"><span class="owner">${esc(o)}/</span><span class="repo">${esc(n)}</span></span></span>`;
}

/** Inline SVG sparkline. */
/** Hours in the largest unit that reads well: 0.4 -> "24 minutes", 30 -> "30 hours", 200 -> "8 days". */
export function duration(hours) {
  const say = (v, unit) => {
    const rounded = v < 10 ? Number(v.toFixed(1)) : Math.round(v);
    return `${rounded} ${unit}${rounded === 1 ? "" : "s"}`;
  };
  if (hours < 1) return say(Math.max(1, Math.round(hours * 60)), "minute");
  if (hours < 48) return say(hours, "hour");
  const days = hours / 24;
  if (days < 21) return say(Math.round(days), "day");
  if (days < 61) return say(Math.round(days / 7), "week");
  if (days < 548) return say(Math.round(days / 30.4), "month");
  return say(days / 365, "year");
}

/** The sentence above a lifecycle chart. `kind` is "merge" or "review"; "" without a yearly figure. */
export function lifecycleHeadline(year, kind) {
  const p50 = year[`${kind}_p50_hours`];
  if (p50 === null) return "";
  return `<p class="headline"><strong>${esc(duration(p50))}</strong> median over the last 12 months, 90% within ${esc(duration(year[`${kind}_p90_hours`]))}</p>`;
}

/** What the figures rest on. The feed has lost events since mid-2025, so the sample is part of the answer. */
export function lifecycleSample(year, kind) {
  return kind === "merge"
    ? `Measured on ${fmt(year.merge_sample)} of ${fmt(year.merged)} merged pull requests in 12 months: those whose opening is also in the source.`
    : `Measured on ${fmt(year.review_sample)} pull requests in 12 months. Reviews by the author or by automation do not count. The source misses some reviews since mid-2025, so recent times can read too long.`;
}

/** The sentence above the bus factor chart, with the change over a year when both ends are known. */
export function busFactorHeadline(points) {
  const now = points.at(-1);
  if (now.bus_factor === null) return "";
  const before = points.at(-13)?.bus_factor ?? null;
  const change =
    before === null ? "" : before === now.bus_factor ? ", the same as a year earlier" : `, ${before} a year earlier`;
  const people = now.bus_factor === 1 ? "1 person" : `${fmt(now.bus_factor)} people`;
  return `<p class="headline"><strong>${people}</strong> opened half of the merged pull requests in 12 months${change}</p>`;
}

/** The sentences above the star accounts chart. States what was seen, never that stars are fake. */
export function starAccountsHeadline({ share, github_share: github, points }) {
  const percent = (v) => (v > 0 && v < 0.01 ? "under 1%" : `${Math.round(v * 100)}%`);
  const unusual = points.filter((p) => p.unusual);
  const name = (p) =>
    `${date(p.month + " 00:00:00")
      .slice(2)
      .trim()} (${percent(p.share)} of ${plural(p.stars, "star")})`;
  const highest = unusual.reduce((top, p) => (top && top.share >= p.share ? top : p), null);
  const finding = !unusual.length
    ? "No month is far above the usual level."
    : unusual.length <= 3
      ? `Far above the usual level in ${unusual.map(name).join(", ")}.`
      : `Far above the usual level in ${unusual.length} of ${points.length} months, most of all ${name(highest)}.`;
  return `<p class="headline"><strong>${percent(share)}</strong> of the stars in 12 months came from single-use accounts. Across GitHub it is ${percent(github)}</p>
    <p class="finding">${esc(finding)}</p>`;
}

/** The sentence above the release chart. */
export function releaseHeadline({ median_days_between: median, releases, only_prereleases, end }) {
  const kind = only_prereleases ? "pre-release" : "release";
  const last = releases[0];
  const ago = Math.floor((Date.parse(end.replace(" ", "T") + "Z") - Date.parse(last.day)) / 86400e3);
  const latest = `the latest ${plural(ago, "day")} before the end of the data`;
  return median === null
    ? `<p class="headline"><strong>${plural(releases.length, kind + " day")}</strong> in 24 months, ${latest}</p>`
    : `<p class="headline"><strong>${median < 1.5 ? "Every day" : `Every ${Math.round(median)} days`}</strong> a new ${kind} by the median, ${latest}</p>`;
}

/** The latest releases with the time and merged work since the one before. */
export function releaseTable(releases) {
  const cell = (v) => (v === null ? `<span class="absent">Not known</span>` : fmt(v));
  const tags = (r) =>
    esc(r.tags.join(", ")) + (r.tag_count > r.tags.length ? ` and ${r.tag_count - r.tags.length} more` : "");
  return `<div class="table-wrap"><table><thead><tr><th scope="col">Release</th><th scope="col">Date</th><th scope="col" class="num">Days since previous</th><th scope="col" class="num">Merged since previous</th></tr></thead><tbody>${releases
    .map(
      (r) =>
        `<tr><td class="tags">${tags(r)}</td><td class="when">${date(r.day + " 00:00:00")}</td><td class="num">${cell(r.days_since_previous)}</td><td class="num">${cell(r.merged_since_previous)}</td></tr>`
    )
    .join("")}</tbody></table></div>`;
}

const PEER_NAMES = {
  stars: "New stars",
  forks: "New forks",
  contributors: "Contributors",
  prs: "Pull requests opened",
  issues: "Issues opened",
};

/** The panel that ranks a repository among similar ones. */
export function peersPanel({ stars, peers, metrics }) {
  if (!peers)
    return `<p class="empty">${stars < 50 ? `Ranking starts at 50 stars, and this repository has ${fmt(stars)}.` : "No repository is close enough in stars to compare with."}</p>`;
  const years =
    peers.year_min === peers.year_max ? `in ${peers.year_min}` : `from ${peers.year_min} to ${peers.year_max}`;
  return `<table class="health"><thead><tr><th scope="col">Last 12 months</th><th scope="col" class="num">This repository</th><th scope="col" class="num">Typical</th><th scope="col" class="num">Higher than</th></tr></thead><tbody>${metrics
    .map(
      (m) =>
        `<tr><th scope="row">${PEER_NAMES[m.id]}</th><td class="num">${fmt(m.value)}</td><td class="num">${fmt(Math.round(m.median))}</td><td class="num"><div class="part-score"><div class="meter" aria-hidden="true"><i style="width:${m.percentile}%"></i></div><b>${m.percentile}%</b></div></td></tr>`
    )
    .join("")}</tbody></table>
    <p class="caveat">Compared with the ${fmt(peers.count)} repositories nearest in stars and age: ${fmt(peers.stars_min)} to ${fmt(peers.stars_max)} stars, first starred ${years}. Typical is the median. A renamed repository counts from its rename.</p>`;
}

const HEALTH_NAMES = {
  review: "Review speed",
  merge_rate: "Merge rate",
  growth: "Contributor growth",
  bus_factor: "Bus factor",
  releases: "Release frequency",
};
const plural = (n, one, many = one + "s") => `${fmt(n)} ${n === 1 ? one : many}`;

/** What a part of the health score measured, or what it lacks, in one line. */
export function healthMeasure(part, i) {
  const missing = part.value === null;
  if (part.id === "review")
    return missing
      ? `Needs ${part.min_sample} reviewed pull requests, has ${fmt(part.sample)}`
      : `First review after ${duration(i.review_hours)}, median of ${plural(part.sample, "pull request")}`;
  if (part.id === "merge_rate")
    return missing
      ? `Needs ${part.min_sample} finished pull requests, has ${fmt(part.sample)}`
      : `${fmt(i.merged_rated)} of ${fmt(part.sample)} finished pull requests were merged`;
  if (part.id === "growth")
    return missing
      ? `Needs ${part.min_sample} pull request authors in the year before, has ${fmt(part.sample)}`
      : `${plural(i.people, "pull request author")}, ${fmt(i.people_before)} in the year before`;
  if (part.id === "bus_factor")
    return missing
      ? `Needs ${part.min_sample} merged pull requests, has ${fmt(part.sample)}`
      : `${i.bus_factor === 1 ? "1 person" : `${fmt(i.bus_factor)} people`} opened half of the merged pull requests`;
  return missing ? "No releases published on GitHub in two years" : `Releases on ${plural(i.release_days, "day")}`;
}

/** The scale of a part in words: "0 at 60 hours, 100 at 1 hour". */
export function healthScale({ id, zero, full }) {
  const unit = {
    review: (v) => plural(v, "hour"),
    merge_rate: (v) => `${Math.round(v * 100)}%`,
    growth: (v) => `${Math.round(v * 100)}% of the year before`,
    bus_factor: (v) => (v === 1 ? "1 person" : `${v} people`),
    releases: (v) => plural(v, "day"),
  }[id];
  return `0 at ${unit(zero)}, 100 at ${unit(full)}`;
}

/** The health score panel. */
export function healthPanel({ score, reason, parts, inputs, sql }, docsUrl) {
  if (reason === "few_merges")
    return `<p class="empty">No score: ${fmt(inputs.merged)} merged pull requests by known people in 12 months, and it takes 20. Projects that review and merge outside GitHub cannot be scored from GitHub activity.</p>`;
  const counted = parts.filter((p) => p.score !== null).length;
  const headline =
    score === null
      ? `<p class="headline">No score: only ${counted} of 5 parts have enough data, and it takes 3</p>`
      : `<p class="headline"><strong>${score}</strong> out of 100${counted < 5 ? `, from ${counted} of 5 parts` : ""}. A typical active project scores about 50</p>`;
  const rows = parts.map(
    (p) =>
      `<tr><th scope="row">${HEALTH_NAMES[p.id]}</th><td class="measure">${esc(healthMeasure(p, inputs))}<span>${esc(healthScale(p))}</span></td><td class="num">${
        p.score === null
          ? `<span class="absent">Not counted</span>`
          : `<div class="part-score"><div class="meter" aria-hidden="true"><i style="width:${p.score}%"></i></div><b>${p.score}</b></div>`
      }</td></tr>`
  );
  return `${headline}<table class="health"><thead><tr><th scope="col">Part</th><th scope="col">Last 12 months</th><th scope="col" class="num">Score</th></tr></thead><tbody>${rows.join("")}</tbody></table>
    <p class="caveat">Every part weighs the same. Each scale runs from the lowest tenth to the highest tenth of 900 active projects. The score describes activity on GitHub, not the quality or security of the code. <a href="${esc(docsUrl)}" target="_blank" rel="noopener">How it is calculated</a> or <a href="#/sql?q=${esc(encodeURIComponent(sql))}">open the query</a>.</p>`;
}

/** The facts line on a repository page, from /api/repo/{owner}/{name}/metadata. Empty when GitHub gave nothing. */
export function repoFacts({ repo, as_of, metadata: m }) {
  if (!m) return "";
  const moved = m.full_name.toLowerCase() !== repo.toLowerCase();
  const items = [
    m.archived && "Archived",
    m.language,
    m.license && `${m.license} license`,
    `${fmt(m.stars)} stars on GitHub on ${date(as_of.slice(0, 10))}`,
    `${fmt(m.open_issues_and_prs)} open issues and pull requests`,
    moved && `Now at ${m.full_name}`,
  ].filter(Boolean);
  return `${m.description ? `<p class="about">${esc(m.description)}</p>` : ""}
    <ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>
    ${m.topics.length ? `<p class="topics">Topics: ${m.topics.map(esc).join(", ")}</p>` : ""}`;
}

export function sparkline(values, w = 88, h = 26) {
  if (!values?.length) return "";
  const max = Math.max(...values, 1);
  const step = values.length > 1 ? w / (values.length - 1) : w;
  const d = values
    .map((v, i) => `${i ? "L" : "M"}${(i * step).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`)
    .join("");
  const end = `${((values.length - 1) * step).toFixed(1)},${h}`;
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path class="spark-area" d="${d}L${end}L0,${h}Z"/><path d="${d}" fill="none" stroke="#f2b33d" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

/** One cell of a readout band. */
export function figure(label, value, { delta = "", star = false } = {}) {
  return `<div class="figure${star ? " star" : ""}"><span class="value" data-count="${Number(value) || 0}">${fmt(value)}</span><span class="label">${esc(label)}</span>${delta ? `<span class="delta">${delta}</span>` : ""}</div>`;
}

/** Counts figures up from zero once, on first load of a page. */
export function countUp(root) {
  if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const els = $$("[data-count]", root);
  const t0 = performance.now();
  const tick = (t) => {
    const k = Math.min(1, (t - t0) / 700);
    const ease = 1 - Math.pow(1 - k, 3);
    for (const el of els) el.textContent = fmt(Math.round(Number(el.dataset.count) * ease));
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export const loading = (h = 300) =>
  `<div class="loading" style="height:${Number(h)}px" role="status" aria-label="Loading"></div>`;
/**
 * An error message. With `retry`, adds a "Try again" button; app.js reloads the current page when it is pressed.
 */
export const errorBlock = (msg, { retry = false } = {}) =>
  `<div class="error" role="alert"><span>${esc(msg)}</span>${
    retry ? '<button type="button" class="btn small" data-retry>Try again</button>' : ""
  }</div>`;

/** Minimal Markdown: paragraphs, **bold**, `code` and "- " lists. Input is escaped first, so it is safe for innerHTML. */
export function miniMarkdown(md) {
  return esc(md)
    .split(/\n{2,}/)
    .map((block) => {
      const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
      const lines = block.split("\n");
      if (lines.every((l) => /^\s*[-*] /.test(l)))
        return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*] /, ""))}</li>`).join("")}</ul>`;
      return `<p>${inline(lines.join("<br>"))}</p>`;
    })
    .join("");
}

const SQL_KEYWORDS =
  /\b(SELECT|FROM|WHERE|AND|OR|NOT|GROUP BY|ORDER BY|LIMIT|AS|IN|WITH|HAVING|DESC|ASC|INTERVAL|DAY|MONTH|YEAR|HOUR|WEEK|ON|JOIN|LEFT|INNER|UNION ALL|CASE|WHEN|THEN|ELSE|END|LIKE|ILIKE|BETWEEN|DISTINCT|OVER|PARTITION BY)\b/g;

/** Syntax colouring for display. Tokenizes so string contents are never re-highlighted. Output is escaped. */
export function highlightSql(sql) {
  const parts = String(sql).split(/('(?:[^'\\]|\\.)*'?)/);
  return parts
    .map((part, i) => {
      if (i % 2 === 1) return `<span class="tok-str">${esc(part)}</span>`;
      return esc(part)
        .replace(SQL_KEYWORDS, '<span class="tok-kw">$1</span>')
        .replace(/(^|[^\w#&])(\d+(?:\.\d+)?)\b/g, '$1<span class="tok-num">$2</span>');
    })
    .join("");
}

let toastTimer;
export function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2600);
}
