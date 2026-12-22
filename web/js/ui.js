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
