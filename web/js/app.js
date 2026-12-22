// OSphere single-page app: hash router, views and command palette.
import { alignByAge } from "./chartplan.js";
import {
  $,
  $$,
  esc,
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
  installAvatarFallback,
  repoName,
  repoFacts,
  busFactorHeadline,
  healthPanel,
  peersPanel,
  releaseHeadline,
  releaseTable,
  starAccountsHeadline,
  lifecycleHeadline,
  lifecycleSample,
  sparkline,
  figure,
  countUp,
  loading,
  errorBlock,
  miniMarkdown,
  highlightSql,
  toast,
} from "./ui.js";
import {
  lineChart,
  barChart,
  durationChart,
  shareChart,
  starHistory,
  heatmap,
  donut,
  autoChart,
  disposeAll,
  SERIES,
  STAR,
} from "./charts.js";
import { mergeGapNote, chartMarks } from "./datanotes.js";
import { DIAL, dialData, dialSvg, dialText, hourLabel, polar } from "./dial.js";
import { COLUMNS } from "./schema.js";
import { PILLARS, VERSIONS } from "./features.js";

const view = $("#view");
let renderToken = 0;
let health = null;

// API --------------------------------------------------------------------------

async function api(path, body) {
  const init =
    body === undefined
      ? undefined
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const res = await fetch("/api" + path, init);
  const json = await res
    .json()
    .catch(() => ({ error: `The server returned an unreadable response (HTTP ${res.status}).` }));
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json;
}

/** Wraps a callback so it only runs if the user is still on the page that started the request. */
const current =
  (token, fn) =>
  (...args) =>
    token === renderToken ? fn(...args) : undefined;

function fill(sel, promise, render, token) {
  promise.then(current(token, render)).catch(
    current(token, (e) => {
      const el = $(sel);
      if (el) el.innerHTML = errorBlock(e.message, { retry: true });
    })
  );
}

// Router -----------------------------------------------------------------------

const ROUTES = [
  [/^\/?$/, explore, "explore", "Explore"],
  [/^\/repo\/([^/]+)\/([^/]+)$/, (m) => repository(decodeURIComponent(m[1]), decodeURIComponent(m[2])), null, null],
  [/^\/dev\/([^/]+)$/, (m) => developer(decodeURIComponent(m[1])), null, null],
  [/^\/compare$/, (m, qs) => compare(qs), "compare", "Compare"],
  [/^\/ask$/, (m, qs) => ask(qs), "ask", "Ask"],
  [/^\/sql$/, (m, qs) => sqlPage(qs), "sql", "SQL"],
  [/^\/roadmap$/, roadmap, "roadmap", "Roadmap"],
  [/^\/data$/, dataCoverage, "data", "Data coverage"],
  [/^\/features$/, () => location.replace("#/roadmap"), "roadmap", null],
];

function route() {
  const [path, query = ""] = (location.hash.slice(1) || "/").split("?");
  const qs = new URLSearchParams(query);
  renderToken++;
  disposeAll();
  for (const [re, render, nav, title] of ROUTES) {
    const m = path.match(re);
    if (!m) continue;
    for (const a of $$(".nav a")) {
      const here = a.dataset.nav === nav;
      // An empty aria-current means "false"; the current link needs the value "page".
      if (here) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
      a.classList.toggle("active", here);
    }
    if (title) document.title = `${title} - OSphere`;
    view.innerHTML = "";
    scrollTo({ top: 0 });
    render(m, qs);
    // Restart the short page fade; CSS turns it off for people who prefer reduced motion.
    view.classList.remove("enter");
    void view.offsetWidth;
    view.classList.add("enter");
    return;
  }
  document.title = "Not found - OSphere";
  view.innerHTML = `<div class="empty"><h1>This page does not exist</h1><p>Check the address, or go back to <a class="link" href="#/">Explore</a>.</p></div>`;
}

/** Updates the address for sharing without re-rendering. */
const setAddress = (hash) => history.replaceState(null, "", hash);

const panel = (id, title, note = "", body = loading(), cls = "") =>
  `<section class="panel ${cls}"><div class="panel-head"><div><h2>${title}</h2>${note ? `<span class="note" id="${id}-note">${note}</span>` : ""}</div><div id="${id}-tools"></div></div><div id="${id}">${body}</div></section>`;

// Explore ----------------------------------------------------------------------

const SUGGESTIONS = [
  "Which repositories gained the most stars in the last 30 days?",
  "Top contributors to facebook/react",
  "Daily stars across GitHub over the last 90 days",
  "Most forked repositories in the last 7 days",
  "Which repositories had the most new issues last month?",
];

function explore() {
  const t = renderToken;
  view.innerHTML = `
    <section class="hero">
      <div class="hero-copy">
        <h1>Open-source activity</h1>
        <p class="lede" id="pulse-range">Public GitHub events in the 24 hours before the end of the data window.</p>
        <form class="ask-form" id="ask-inline" role="search">
          <label class="sr-only" for="ask-inline-q">Ask a question about GitHub activity</label>
          <input class="input" id="ask-inline-q" name="q" placeholder="Ask about stars, pull requests, issues or contributors" />
          <button class="btn primary" type="submit">Ask</button>
        </form>
        <ul class="prompts" aria-label="Example questions">${SUGGESTIONS.slice(0, 3)
          .map((s) => `<li><a href="#/ask?q=${encodeURIComponent(s)}">${esc(s)}</a></li>`)
          .join("")}</ul>
      </div>
      <div class="hero-dial" id="pulse-dial">${loading(360)}</div>
    </section>
    <div class="readout" id="pulse-figures">${loading(84)}</div>
    <div class="grid cols-main">
      <section class="panel">
        <div class="panel-head"><div><h2>Trending repositories</h2><span class="note" id="trend-note">New stars from unique accounts</span></div>
          <div class="segmented" id="trend-range" role="group" aria-label="Time range"><button data-d="1">24 hours</button><button data-d="7">7 days</button><button data-d="30">30 days</button></div></div>
        <div id="trending">${loading(520)}</div>
      </section>
      ${panel("owners", "Rising owners", "Accounts whose repositories gained the most stars in 7 days", loading(520))}
    </div>`;

  $("#ask-inline").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = $("#ask-inline-q").value.trim() || SUGGESTIONS[0];
    location.hash = "#/ask?q=" + encodeURIComponent(q);
  });

  api("/pulse")
    .then(current(t, renderPulse))
    .catch(
      current(t, (e) => {
        // One request feeds the dial and the figures, so report a failure once.
        $("#pulse-dial").innerHTML = "";
        $("#pulse-figures").innerHTML = errorBlock(e.message, { retry: true });
      })
    );
  fill("#owners", api("/creators?days=7"), renderOwners, t);
  const loadTrending = (days) => {
    $$("#trend-range button").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.d) === days)));
    $("#trending").innerHTML = loading(520);
    fill("#trending", api(`/trending?days=${days}`), renderTrending, t);
  };
  $$("#trend-range button").forEach((b) => b.addEventListener("click", () => loadTrending(Number(b.dataset.d))));
  loadTrending(7);
}

function renderPulse(p) {
  const x = p.totals;
  $("#pulse-range").textContent = `Public GitHub events in the 24 hours to ${date(p.end)}, 00:00 UTC.`;
  $("#pulse-figures").innerHTML =
    figure("events", x.events) +
    figure("new stars", x.stars, { star: true }) +
    figure("pull requests opened", x.prs) +
    figure("pushes", x.pushes) +
    figure("active developers", x.developers) +
    figure("active repositories", x.repos);
  countUp($("#pulse-figures"));

  renderDial(p.series);
}

const DIAL_TYPES = [
  ["PullRequestEvent", "Pull requests", SERIES[0]],
  ["IssueCommentEvent", "Comments", SERIES[1]],
  ["WatchEvent", "Stars", STAR],
  ["IssuesEvent", "Issues", SERIES[2]],
  ["ForkEvent", "Forks", SERIES[3]],
  ["ReleaseEvent", "Releases", SERIES[5]],
];

function renderDial(series) {
  const data = dialData(series, DIAL_TYPES);
  const root = $("#pulse-dial");
  root.innerHTML = `
    <div class="dial" id="dial" tabindex="0" role="slider" aria-label="Activity by hour of the day" aria-valuemin="0" aria-valuemax="23" aria-valuenow="0">
      ${dialSvg(data, DIAL_TYPES)}
      <div class="dial-center" aria-hidden="true"><span class="value" id="dial-value"></span><span class="label" id="dial-label"></span></div>
    </div>
    <div class="dial-legend">
      <h2>The day by the hour</h2><p class="note">Every event except pushes. Point at an hour, or use the arrow keys.</p>
      <dl>${DIAL_TYPES.map(([, label, color]) => `<div><dt><i style="background:${color}"></i>${label}</dt><dd></dd></div>`).join("")}</dl>
    </div>`;
  const dial = $("#dial");
  const body = $(".dial-body", dial);
  let picked = null; // chosen with the keyboard or a click; pointing only previews
  const show = (hour) => {
    const values = hour === null ? data.totals : data.hours[hour].values;
    $("#dial-value").textContent = fmt(hour === null ? data.total : data.hours[hour].total);
    $("#dial-label").textContent = hour === null ? "in 24 hours" : hourLabel(hour);
    $$("dd", root).forEach((dd, i) => (dd.textContent = fmt(values[i])));
    $$(".dial-hour", dial).forEach((g) => g.classList.toggle("on", Number(g.dataset.h) === hour));
    dial.classList.toggle("focused", hour !== null);
    const [x, y] = polar(((hour ?? 0) + 0.5) * 15, DIAL.orbit);
    body.setAttribute("cx", x);
    body.setAttribute("cy", y);
    dial.setAttribute("aria-valuenow", String(hour ?? 0));
    dial.setAttribute("aria-valuetext", dialText(data, hour, DIAL_TYPES));
  };
  dial.addEventListener("pointerover", (e) => {
    const g = e.target.closest(".dial-hour");
    if (g) show(Number(g.dataset.h));
  });
  dial.addEventListener("pointerleave", () => show(picked));
  dial.addEventListener("click", (e) => {
    const g = e.target.closest(".dial-hour");
    picked = g && Number(g.dataset.h) !== picked ? Number(g.dataset.h) : null;
    show(picked);
  });
  dial.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (step) picked = picked === null ? (step > 0 ? 0 : 23) : (picked + step + 24) % 24;
    else if (e.key === "Home") picked = 0;
    else if (e.key === "End") picked = 23;
    else if (e.key === "Escape") picked = null;
    else return;
    e.preventDefault();
    show(picked);
  });
  show(null);
}

function renderTrending(d) {
  const max = Math.max(1, ...d.repos.map((r) => r.stars));
  $("#trend-note").textContent =
    `New stars from unique accounts, ${d.days === 1 ? "24 hours" : `${d.days} days`} to ${date(d.end)}`;
  if (!d.repos.length)
    return ($("#trending").innerHTML = `<p class="empty">No stars were recorded in this window.</p>`);
  $("#trending").innerHTML = `<div class="table-wrap" style="max-height:none"><table class="trending">
    <thead><tr><th scope="col">#</th><th scope="col">Repository</th><th scope="col">Daily stars</th><th scope="col" class="num">Stars</th><th scope="col" class="num">Forks</th><th scope="col" class="num">PRs</th></tr></thead>
    <tbody>${d.repos
      .map(
        (r, i) => `<tr data-href="${repoHref(r.repo)}">
          <td class="rank">${i + 1}</td>
          <td class="grow"><a href="${repoHref(r.repo)}">${repoName(r.repo)}</a></td>
          <td class="trend">${sparkline(r.spark, 112, 34)}</td>
          <td class="num stars">${fmt(r.stars)}<div class="meter"><i style="width:${((r.stars / max) * 100).toFixed(1)}%"></i></div></td>
          <td class="num">${fmt(r.forks)}</td><td class="num">${fmt(r.prs)}</td></tr>`
      )
      .join("")}</tbody></table></div>`;
  bindRowLinks("#trending");
}

function renderOwners(d) {
  if (!d.creators.length)
    return ($("#owners").innerHTML = `<p class="empty">No owners gained stars in this window.</p>`);
  $("#owners").innerHTML = `<div class="list">${d.creators
    .slice(0, 12)
    .map(
      (c) => `<a href="${repoHref(c.top_repo)}">${avatar(c.owner)}
        <span class="body"><span class="name">${esc(c.owner)}</span><span class="sub">${esc(c.top_repo.split("/")[1])}${c.repos > 1 ? ` and ${c.repos - 1} more` : ""}</span></span>
        <span class="figure-sm">${fmt(c.stars)}</span></a>`
    )
    .join("")}</div>`;
}

function bindRowLinks(sel) {
  $$(`${sel} tr[data-href]`).forEach((tr) =>
    tr.addEventListener("click", (e) => {
      if (!e.target.closest("a")) location.hash = tr.dataset.href;
    })
  );
}

// Repository -------------------------------------------------------------------

async function repository(owner, name) {
  const t = renderToken;
  const full = `${owner}/${name}`;
  document.title = `${full} - OSphere`;
  const base = `/repo/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  view.innerHTML = `
    <div class="entity">${avatar(owner, "large")}
      <div><h1><span class="owner">${esc(owner)}/</span>${esc(name)}</h1><p class="lede" id="repo-range">Public activity on GitHub</p></div>
      <div class="actions">
        <a class="btn" href="https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(name)}" target="_blank" rel="noopener">View on GitHub <svg class="icon"><use href="#i-external" /></svg></a>
        <a class="btn" href="#/compare?repos=${encodeURIComponent(full)}">Compare</a>
        <button class="btn primary" id="summary-btn" type="button">Summarize</button>
      </div>
    </div>
    <div id="repo-facts" class="facts" hidden></div>
    <div class="readout" id="repo-figures">${loading(84)}</div>
    <div id="summary-slot"></div>
    ${panel("health", "Health score", "Five measures of how the project works on GitHub, last 12 months", loading(330), "mb")}
    ${panel("peers", "Among similar repositories", "Activity against repositories with about the same stars and age", loading(290), "mb")}
    ${panel("stars", "Star history", "Monthly new stars and the running total", `<div class="chart tall">${loading(360)}</div>`)}
    <div class="mt">${panel(
      "star-accounts",
      "Star authenticity",
      "How many stars came from accounts that did nothing else",
      `<div class="offer"><p>Looks up the public history of up to 5,000 accounts that starred this repository. Takes a few seconds.</p><button class="btn" id="star-check" type="button">Check the stars</button></div>`
    )}</div>
    <div class="grid cols-2 mt">
      ${panel("flow", "Pull requests and issues", "Opened against merged or closed, last 24 months", `<div class="chart">${loading(300)}</div>`)}
      ${panel("heat", "When contributions happen", "Weekday and hour in UTC, last 12 months", `<div class="chart">${loading(300)}</div>`)}
    </div>
    <div class="grid cols-2 mt">
      ${panel("review-time", "Time to first review", "From opening to the first review by another person", loading(300))}
      ${panel("merge-time", "Time to merge", "From opening to merge", loading(300))}
    </div>
    <div class="mt">${panel("bus-factor", "Bus factor", "How much of the merged work rests on a few people. Each month looks back over 12 months", loading(300))}</div>
    <div class="mt">${panel("releases", "Releases", "Days with a release per month, last 24 months, and the work between releases", loading(300))}</div>
    <div class="mt">${panel("contributors", "Top contributors", "Last 12 months, automation accounts excluded", loading(300))}</div>`;

  let o;
  try {
    o = await api(base + "/overview");
  } catch (e) {
    if (t === renderToken) $("#repo-figures").outerHTML = errorBlock(e.message, { retry: true });
    return;
  }
  if (t !== renderToken) return;
  if (o.redirect) return location.replace(repoHref(o.redirect));
  if (!o.found) {
    view.innerHTML = `<div class="empty"><h1>No public activity for ${esc(full)}</h1><p>Check the owner and name, or search with <kbd>Ctrl K</kbd>.</p></div>`;
    return;
  }

  // Extra facts, so a failure is silent: the page is complete without them.
  api(base + "/metadata")
    .then((d) => {
      const html = repoFacts(d);
      if (t !== renderToken || !html) return;
      $("#repo-facts").innerHTML = html;
      $("#repo-facts").hidden = false;
    })
    .catch(() => {});

  const growth = o.stars_prev_30d > 0 ? Math.round(((o.stars_30d - o.stars_prev_30d) / o.stars_prev_30d) * 100) : null;
  const mergeRate = pct(o.prs_merged, o.prs_opened);
  const closeRate = pct(o.issues_closed, o.issues_opened);
  $("#repo-range").textContent = `Public activity from ${date(o.first_seen)} to ${lastIncludedDay(o.end)}`;
  $("#repo-figures").innerHTML =
    figure("stars", o.stars, { star: true, delta: "ever given, including later removed" }) +
    figure("stars in 30 days", o.stars_30d, {
      delta:
        growth === null
          ? ""
          : `<span class="${growth >= 0 ? "up" : "down"}">${growth >= 0 ? "+" : ""}${growth}%</span> against the previous 30 days`,
    }) +
    figure("forks", o.forks) +
    figure("contributors", o.contributors, { delta: `${fmt(o.contributors_30d)} active in 30 days` }) +
    figure("pull requests", o.prs_opened, { delta: mergeRate === null ? "" : `${mergeRate}% merged` }) +
    figure("issues", o.issues_opened, { delta: closeRate === null ? "" : `${closeRate}% closed` });

  fill("#peers", api(base + "/peers"), (d) => ($("#peers").innerHTML = peersPanel(d)), t);
  fill("#health", api(base + "/health"), (d) => ($("#health").innerHTML = healthPanel(d, HEALTH_DOCS_URL)), t);
  fill(
    "#stars",
    api(base + "/stars"),
    (d) =>
      d.points.length
        ? starHistory($("#stars .chart"), d.points)
        : ($("#stars").innerHTML = `<p class="empty">No stars yet.</p>`),
    t
  );
  fill(
    "#flow",
    api(base + "/flow"),
    (d) => {
      if (!d.points.length)
        return ($("#flow").innerHTML = `<p class="empty">No pull request or issue activity in the last 24 months.</p>`);
      barChart($("#flow .chart"), {
        x: d.points.map((p) => p.month.slice(0, 7)),
        series: [
          { name: "PRs opened", data: d.points.map((p) => p.prs_opened) },
          { name: "PRs merged", data: d.points.map((p) => p.prs_merged) },
          { name: "Issues opened", data: d.points.map((p) => p.issues_opened) },
          { name: "Issues closed", data: d.points.map((p) => p.issues_closed) },
        ],
      });
      const caveat = mergeGapNote(d.points.map((p) => p.month));
      if (caveat) $("#flow").insertAdjacentHTML("beforeend", `<p class="caveat">${esc(caveat)}</p>`);
    },
    t
  );
  fill(
    "#bus-factor",
    api(base + "/bus-factor"),
    (d) => {
      const now = d.points.at(-1);
      if (now.bus_factor === null)
        return ($("#bus-factor").innerHTML =
          `<p class="empty">Fewer than 20 merged pull requests by known people in 12 months. Work pushed without a pull request is not counted.</p>`);
      const share = (v) => `${Math.round(v * 100)}%`;
      $("#bus-factor").innerHTML = `${busFactorHeadline(d.points)}
        <div class="cols-share"><div class="chart"></div>
        <table><thead><tr><th scope="col">Person</th><th scope="col" class="num">Merged</th><th scope="col" class="num">Share</th></tr></thead><tbody>${d.leaders
          .map(
            (l) =>
              `<tr><td><a href="${devHref(l.login)}" class="who">${avatar(l.login, "round")}<span class="name">${esc(l.login)}</span></a></td><td class="num">${fmt(l.merged)}</td><td class="num">${share(l.merged / now.merged)}</td></tr>`
          )
          .join("")}</tbody></table></div>
        <p class="caveat">Based on ${fmt(now.merged)} merged pull requests by ${fmt(now.people)} people whose opening is in the source. Automation is excluded, and work pushed without a pull request is not counted.</p>`;
      shareChart($("#bus-factor .chart"), {
        x: d.points.map((p) => p.month.slice(0, 7)),
        series: [
          { name: "Top person", data: d.points.map((p) => p.top1) },
          { name: "Top 3", data: d.points.map((p) => p.top3) },
          { name: "Top 5", data: d.points.map((p) => p.top5) },
        ],
        description: `Share of merged pull requests by the most active people. In ${now.month.slice(0, 7)} the top person opened ${share(now.top1)}, the top 3 ${share(now.top3)} and the top 5 ${share(now.top5)}.`,
      });
    },
    t
  );
  fill(
    "#releases",
    api(base + "/releases"),
    (d) => {
      if (!d.releases.length)
        return ($("#releases").innerHTML =
          `<p class="empty">No releases published on GitHub in the last 24 months. Tags without a release are not in the source.</p>`);
      $("#releases").innerHTML = `${releaseHeadline(d)}<div class="chart short"></div>${releaseTable(d.releases)}
        <p class="caveat">Tags published on the same day are one release. Pre-releases are recognised by names such as rc, beta or nightly${d.only_prereleases ? "; this project publishes nothing else, so they are listed" : " and left out of the list"}. Merged counts are not known for releases that span the weeks without merge data, 9 October to 1 December 2025.</p>`;
      barChart($("#releases .chart"), {
        x: d.points.map((p) => p.month.slice(0, 7)),
        series: [
          { name: "Releases", data: d.points.map((p) => p.stable_days) },
          { name: "Pre-releases", data: d.points.map((p) => p.prerelease_days) },
        ],
      });
    },
    t
  );
  const lifecycle = api(base + "/lifecycle");
  for (const [sel, kind, name] of [
    ["#review-time", "review", "Time to first review"],
    ["#merge-time", "merge", "Time to merge"],
  ]) {
    const p50 = `${kind}_p50_hours`;
    fill(
      sel,
      lifecycle,
      (d) => {
        if (!d.points.some((p) => p[p50] !== null))
          return ($(sel).innerHTML =
            `<p class="empty">No month in the last 24 has at least 5 pull requests to measure.</p>`);
        $(sel).innerHTML =
          `${lifecycleHeadline(d.year, kind)}<div class="chart"></div><p class="caveat">${esc(lifecycleSample(d.year, kind))}</p>`;
        durationChart($(`${sel} .chart`), {
          x: d.points.map((p) => p.month.slice(0, 7)),
          p50: d.points.map((p) => p[p50]),
          p90: d.points.map((p) => p[`${kind}_p90_hours`]),
          name,
        });
      },
      t
    );
  }
  fill(
    "#heat",
    api(base + "/heatmap"),
    (d) =>
      d.cells.length
        ? heatmap($("#heat .chart"), d.cells)
        : ($("#heat").innerHTML = `<p class="empty">No contributions in the last 12 months.</p>`),
    t
  );
  fill(
    "#contributors",
    api(base + "/contributors"),
    (d) => {
      if (!d.contributors.length)
        return ($("#contributors").innerHTML =
          `<p class="empty">No contributions from people in the last 12 months.</p>`);
      $("#contributors").innerHTML =
        `<div class="table-wrap"><table><thead><tr><th scope="col">#</th><th scope="col">Developer</th><th scope="col" class="num">PRs opened</th><th scope="col" class="num">Reviews</th><th scope="col" class="num">Pushes</th><th scope="col" class="num">Comments</th></tr></thead><tbody>${d.contributors
          .map(
            (c, i) =>
              `<tr data-href="${devHref(c.login)}"><td class="rank">${i + 1}</td><td class="grow"><a href="${devHref(c.login)}" class="who">${avatar(c.login, "round")}<span class="name">${esc(c.login)}</span></a></td><td class="num">${fmt(c.prs)}</td><td class="num">${fmt(c.reviews)}</td><td class="num">${fmt(c.pushes)}</td><td class="num">${fmt(c.comments)}</td></tr>`
          )
          .join("")}</tbody></table></div>`;
      bindRowLinks("#contributors");
    },
    t
  );

  // On request only: it reads every event of the sampled accounts, far more than the rest of the page together.
  $("#star-check").addEventListener("click", () => {
    $("#star-accounts").innerHTML = loading(340);
    fill(
      "#star-accounts",
      api(base + "/star-accounts"),
      (d) => {
        if (d.share === null)
          return ($("#star-accounts").innerHTML =
            `<p class="empty">Fewer than 30 accounts starred this repository in 12 months, too few to judge.</p>`);
        $("#star-accounts").innerHTML = `${starAccountsHeadline(d)}<div class="chart"></div>
          <p class="caveat">Based on ${fmt(d.sampled)} accounts. Single-use means one day of public activity, with one or two events, ever. That happens for innocent reasons too: people join GitHub to star a project they heard of, or when a product asks them to. A high share is a reason to look closer, not proof that stars were bought.</p>`;
        shareChart($("#star-accounts .chart"), {
          x: d.points.map((p) => p.month.slice(0, 7)),
          series: [
            { name: "This repository", data: d.points.map((p) => p.share) },
            { name: "All of GitHub", data: d.points.map((p) => p.github_share) },
          ],
          description: `Share of stars from single-use accounts per month: ${Math.round(d.share * 100)}% over 12 months, against ${Math.round(d.github_share * 100)}% across GitHub.`,
        });
      },
      t
    );
  });

  $("#summary-btn").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = "Summarizing";
    $("#summary-slot").innerHTML = `<div class="mt">${panel("summary", "Summary", "", loading(110))}</div>`;
    try {
      const s = await api(base + "/brief", {});
      if (t !== renderToken) return;
      $("#summary-note")?.remove();
      $("#summary").innerHTML =
        `${s.notice ? `<p class="notice">${esc(s.notice)}</p>` : ""}<div class="summary">${miniMarkdown(s.markdown)}</div><p class="mode">${modeLabel(s)}</p>`;
    } catch (err) {
      if (t === renderToken) $("#summary").innerHTML = errorBlock(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Summarize";
    }
  });
}

const modeLabel = (r) =>
  r.mode === "model"
    ? `Written by <b>${esc(r.model)}</b> from the figures above.`
    : "Written with <b>built-in rules</b> from the figures above.";

// Developer --------------------------------------------------------------------

async function developer(login) {
  const t = renderToken;
  document.title = `${login} - OSphere`;
  view.innerHTML = `
    <div class="entity">${avatar(login, "large round")}
      <div><h1>${esc(login)}</h1><p class="lede" id="dev-range">Public activity on GitHub</p></div>
      <div class="actions"><a class="btn" href="https://github.com/${encodeURIComponent(login)}" target="_blank" rel="noopener">View on GitHub <svg class="icon"><use href="#i-external" /></svg></a></div>
    </div>
    <div class="readout" id="dev-figures">${loading(84)}</div>
    <div id="dev-body"></div>`;
  let d;
  try {
    d = await api(`/developer/${encodeURIComponent(login)}`);
  } catch (e) {
    if (t === renderToken) $("#dev-figures").outerHTML = errorBlock(e.message, { retry: true });
    return;
  }
  if (t !== renderToken) return;
  if (!d.found) {
    view.innerHTML = `<div class="empty"><h1>No public activity for ${esc(login)}</h1><p>Usernames are case-sensitive here. Search with <kbd>Ctrl K</kbd> to find the exact spelling.</p></div>`;
    return;
  }
  const count = (type) => d.mix.find((m) => m.type === type)?.count || 0;
  $("#dev-range").textContent = `Public activity from ${date(d.first_seen)} to ${date(d.last_seen)}`;
  $("#dev-figures").innerHTML =
    figure("public events", d.total) +
    figure("pushes", count("PushEvent")) +
    figure("pull request events", count("PullRequestEvent")) +
    figure("issue comments", count("IssueCommentEvent"));
  const maxRepo = Math.max(1, ...d.repos.map((r) => r.events));
  $("#dev-body").innerHTML = `
    ${panel("dev-monthly", "Contributions per month", "Last 24 months", `<div class="chart"></div>`)}
    <div class="grid cols-2 mt">
      ${panel("dev-heat", "Contribution rhythm", "Weekday and hour in UTC, last 12 months", `<div class="chart"></div>`)}
      ${panel("dev-mix", "Activity mix", "All public events by type", `<div class="chart"></div>`)}
    </div>
    <div class="mt">${panel(
      "dev-repos",
      "Repositories",
      "Where this developer contributes most",
      `<div class="list">${
        d.repos
          .map(
            (r) =>
              `<a href="${repoHref(r.repo)}">${avatar(ownerOf(r.repo))}<span class="body"><span class="name">${esc(r.repo)}</span><span class="sub">${fmt(r.prs)} PRs, ${fmt(r.pushes)} pushes</span><span class="meter"><i style="width:${((r.events / maxRepo) * 100).toFixed(1)}%"></i></span></span><span class="figure-sm" style="color:var(--text)">${fmt(r.events)}</span></a>`
          )
          .join("") || `<p class="empty">No contributions to repositories yet.</p>`
      }</div>`
    )}</div>`;
  if (d.monthly.length)
    lineChart($("#dev-monthly .chart"), {
      x: d.monthly.map((m) => m.month.slice(0, 7)),
      series: [{ name: "Contributions", data: d.monthly.map((m) => m.events) }],
      area: true,
    });
  else $("#dev-monthly").innerHTML = `<p class="empty">No contributions in the last 24 months.</p>`;
  if (d.heatmap.length) heatmap($("#dev-heat .chart"), d.heatmap);
  else $("#dev-heat").innerHTML = `<p class="empty">No contributions in the last 12 months.</p>`;
  donut(
    $("#dev-mix .chart"),
    d.mix.slice(0, 8).map((m) => ({ name: m.type.replace(/Event$/, ""), value: m.count }))
  );
}

// Compare ----------------------------------------------------------------------

function compare(qs) {
  const t = renderToken;
  let repos = (qs.get("repos") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 4);
  if (!qs.has("repos")) repos = ["facebook/react", "vuejs/vue", "sveltejs/svelte"];
  let byAge = qs.get("align") === "age";

  view.innerHTML = `
    <div class="page-head"><div><h1>Compare repositories</h1><p class="lede">Star histories and key totals for up to four repositories.</p></div></div>
    <section class="panel"><div class="filters">
      <div class="picked" id="picked"></div>
      <form id="add-repo" class="filters" style="margin-left:auto">
        <label class="sr-only" for="add-repo-q">Repository to add</label>
        <input class="input" id="add-repo-q" list="repo-suggestions" placeholder="owner/name" autocomplete="off" style="width:240px" />
        <datalist id="repo-suggestions"></datalist><button class="btn" type="submit">Add</button>
      </form></div></section>
    <div class="mt">${panel("race", "Total stars over time", "Cumulative, by month", `<div class="chart tall"></div>`)}</div>
    <div class="mt">${panel("scorecard", "Scorecard", "The highest value in each row is marked", loading(220))}</div>`;

  $("#race-tools").innerHTML =
    `<div class="segmented" role="group" aria-label="Start of each line"><button type="button" data-age="false">By date</button><button type="button" data-age="true">By age</button></div>`;
  const address = () => {
    setAddress("#/compare?repos=" + repos.map(encodeURIComponent).join(",") + (byAge ? "&align=age" : ""));
    $$("#race-tools button").forEach((b) =>
      b.setAttribute("aria-pressed", String((b.dataset.age === "true") === byAge))
    );
    $("#race-note").textContent = byAge ? "Cumulative, from each repository's first month" : "Cumulative, by month";
  };
  let latest = null;
  const drawRace = () => {
    const d = latest;
    disposeAll();
    $("#race").innerHTML = `<div class="chart tall"></div>`;
    if (!byAge)
      return lineChart($("#race .chart"), {
        endLabels: true,
        x: d.months.map((m) => m.slice(0, 7)),
        series: d.series.map((s) => ({ name: s.repo, data: s.cumulative })),
      });
    const aligned = alignByAge(d.months, d.series);
    lineChart($("#race .chart"), { x: aligned.x, series: aligned.series.map((s) => ({ name: s.repo, data: s.data })) });
    const starts = aligned.series.filter((s) => s.from).map((s) => `${s.repo} in ${s.from.slice(0, 7)}`);
    $("#race").insertAdjacentHTML(
      "beforeend",
      `<p class="caveat">Month 1 is the first month with a star under the current name: ${esc(starts.join(", "))}. A repository that was renamed or moved starts at that point, with its earlier stars missing.</p>`
    );
  };
  $$("#race-tools button").forEach((b) =>
    b.addEventListener("click", () => {
      byAge = b.dataset.age === "true";
      address();
      if (latest) drawRace();
    })
  );

  const update = () => {
    latest = null;
    address();
    $("#picked").innerHTML = repos
      .map(
        (r, i) =>
          `<span><i style="background:${SERIES[i]}"></i><a href="${repoHref(r)}">${esc(r)}</a><button type="button" data-i="${i}" aria-label="Remove ${esc(r)}">&times;</button></span>`
      )
      .join("");
    $$("#picked button").forEach((b) =>
      b.addEventListener("click", () => {
        repos.splice(Number(b.dataset.i), 1);
        update();
      })
    );
    disposeAll();
    if (repos.length < 2) {
      $("#race").innerHTML = `<p class="empty">Add at least two repositories to compare them.</p>`;
      $("#scorecard").innerHTML = "";
      return;
    }
    $("#race").innerHTML = `<div class="chart tall">${loading(360)}</div>`;
    $("#scorecard").innerHTML = loading(220);
    fill(
      "#race",
      api("/compare?repos=" + repos.map(encodeURIComponent).join(",")),
      (d) => {
        latest = d;
        drawRace();
        const rows = [
          ["Total stars", "stars"],
          ["Stars in the last 30 days", "stars_30d"],
          ["Forks", "forks"],
          ["Contributors", "contributors"],
          ["Pull requests opened", "prs"],
          ["Issues opened", "issues"],
        ];
        $("#scorecard").innerHTML =
          `<div class="table-wrap"><table class="scorecard"><thead><tr><th scope="col">Metric</th>${d.totals.map((x) => `<th scope="col" class="num">${esc(x.repo)}</th>`).join("")}</tr></thead><tbody>${rows
            .map(([label, k]) => {
              const best = Math.max(...d.totals.map((x) => x[k]));
              return `<tr><td>${label}</td>${d.totals.map((x, i) => `<td class="num${x[k] === best && best > 0 ? " lead" : ""}">${fmt(x[k])}<div class="meter"><i style="width:${best > 0 ? ((x[k] / best) * 100).toFixed(1) : 0}%;background:${SERIES[i]}"></i></div></td>`).join("")}</tr>`;
            })
            .join("")}</tbody></table></div>`;
      },
      t
    );
  };

  let timer;
  $("#add-repo-q").addEventListener("input", (e) => {
    clearTimeout(timer);
    const q = e.target.value.trim();
    if (q.length < 2) return;
    timer = setTimeout(
      () =>
        api("/search?q=" + encodeURIComponent(q))
          .then(
            (r) => ($("#repo-suggestions").innerHTML = r.repos.map((x) => `<option value="${esc(x.name)}">`).join(""))
          )
          .catch(() => {}),
      250
    );
  });
  $("#add-repo").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = $("#add-repo-q")
      .value.trim()
      .replace(/^https?:\/\/github\.com\//, "")
      .replace(/\/$/, "");
    if (!/^[\w.-]+\/[\w.-]+$/.test(v)) return toast("Enter a repository as owner/name, for example facebook/react.");
    if (repos.includes(v)) return toast(`${v} is already in the comparison.`);
    if (repos.length >= 4) return toast("Remove a repository first. Up to four can be compared.");
    repos.push(v);
    $("#add-repo-q").value = "";
    update();
  });
  update();
}

// Ask --------------------------------------------------------------------------

function ask(qs) {
  const t = renderToken;
  const q = qs.get("q") || "";
  view.innerHTML = `
    <div class="page-head"><div><h1>Ask</h1><p class="lede">Questions are answered with one read-only ClickHouse query. The SQL is shown under every answer and can be opened in the SQL page.</p></div></div>
    <form class="ask-form" id="ask-form">
      <label class="sr-only" for="ask-q">Question</label>
      <textarea class="textarea" id="ask-q" rows="2" placeholder="Which repositories gained the most stars in the last 30 days?">${esc(q)}</textarea>
      <button class="btn primary" type="submit" id="ask-btn">Ask</button>
    </form>
    <div class="suggestions" role="group" aria-label="Example questions">${SUGGESTIONS.map((s) => `<button type="button" data-q="${esc(s)}">${esc(s)}</button>`).join("")}</div>
    <div id="answer" class="mt"></div>`;
  const form = $("#ask-form");
  const input = $("#ask-q");
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return input.focus();
    if (v === q) run(v);
    else location.hash = "#/ask?q=" + encodeURIComponent(v);
  });
  $$(".suggestions button").forEach((b) =>
    b.addEventListener("click", () => (location.hash = "#/ask?q=" + encodeURIComponent(b.dataset.q)))
  );

  async function run(question) {
    const btn = $("#ask-btn");
    btn.disabled = true;
    btn.textContent = "Asking";
    $("#answer").innerHTML = panel("result", "Answering", "Writing the query and running it", loading(300));
    try {
      const r = await api("/ask", { question });
      if (t !== renderToken) return;
      $("#answer").innerHTML = `
        <section class="panel"><div class="panel-head"><div><h2>${esc(r.title || "Result")}</h2><span class="note">${esc(r.explanation || "")}</span></div></div>
          ${r.notice ? `<p class="notice">${esc(r.notice)}</p>` : ""}
          ${r.error ? errorBlock(r.error) : resultBlock(r.result)}
          ${r.corrected ? `<details class="corrected"><summary>The first query was rejected and corrected once</summary><p>${esc(r.corrected.error)}</p><pre class="code">${highlightSql(r.corrected.sql)}</pre></details>` : ""}
          <p class="mode">${r.mode === "model" ? `Query written by <b>${esc(r.model)}</b>.` : "Query chosen by <b>built-in rules</b>."}</p></section>
        <section class="panel mt"><div class="panel-head"><h2>SQL</h2><a class="btn small" href="#/sql?q=${encodeURIComponent(r.sql)}">Open in SQL page</a></div><pre class="code">${highlightSql(r.sql)}</pre></section>`;
      paintResult($("#answer"), r.result, r.chart);
    } catch (err) {
      if (t === renderToken) $("#answer").innerHTML = errorBlock(err.message);
    } finally {
      if (t === renderToken) {
        btn.disabled = false;
        btn.textContent = "Ask";
      }
    }
  }
  if (q) run(q);
  else input.focus();
}

function resultBlock(result) {
  if (!result) return "";
  if (!result.data?.length) return `<p class="empty">The query ran and returned no rows.</p>`;
  const s = result.statistics || {};
  const only = result.data.length === 1 && result.meta.length === 1 ? result.meta[0].name : null;
  const label = only?.replace(/^prs_/, "pull_requests_").replaceAll("_", " ");
  const single = only
    ? `<div class="readout">${typeof result.data[0][only] === "number" ? figure(label, result.data[0][only]) : `<div class="figure"><span class="value">${esc(result.data[0][only])}</span><span class="label">${esc(label)}</span></div>`}</div>`
    : `<div class="chart tall" data-result-chart></div><div class="mt">${dataTable(result.data, result.meta)}</div>`;
  return `${single}
    <div class="stats"><span><b>${s.elapsed !== undefined ? fmt(Math.round(s.elapsed * 1000)) + " ms" : "n/a"}</b> in ClickHouse</span><span><b>${compact(s.rows_read)}</b> rows read</span><span><b>${bytes(s.bytes_read)}</b> scanned</span><span><b>${fmt(result.rows)}</b> rows returned</span>${result.cached ? "<span>served from cache</span>" : ""}</div>`;
}

function paintResult(root, result, hint) {
  const el = $("[data-result-chart]", root);
  if (!el || !result?.data?.length) return;
  const plan = autoChart(el, result.data, result.meta, hint || {});
  if (plan.kind !== "line" && plan.kind !== "bar") el.remove();
}

function dataTable(rows, meta) {
  const cols = meta.map((m) => m.name);
  const numeric = new Set(meta.filter((m) => /Int|Float|Decimal/.test(m.type)).map((m) => m.name));
  const cell = (c, v) => {
    if (v === null || v === undefined) return `<span class="note">null</span>`;
    if (typeof v === "object") return esc(JSON.stringify(v));
    if (numeric.has(c)) return fmt(v);
    const s = String(v);
    if (/repo/i.test(c) && /^[\w.-]+\/[\w.-]+$/.test(s)) return `<a href="${repoHref(s)}">${esc(s)}</a>`;
    if (/(login|developer|actor|author|user)/i.test(c) && /^[\w.-]+$/.test(s))
      return `<a href="${devHref(s)}">${esc(s)}</a>`;
    return esc(s.length > 160 ? s.slice(0, 160) + "..." : s);
  };
  return `<div class="table-wrap"><table><thead><tr>${cols.map((c) => `<th scope="col" class="${numeric.has(c) ? "num" : ""}">${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows
    .slice(0, 300)
    .map(
      (r) => `<tr>${cols.map((c) => `<td class="${numeric.has(c) ? "num" : ""}">${cell(c, r[c])}</td>`).join("")}</tr>`
    )
    .join(
      ""
    )}</tbody></table></div>${rows.length > 300 ? `<p class="note">Showing the first 300 of ${fmt(rows.length)} rows.</p>` : ""}`;
}

// SQL --------------------------------------------------------------------------

const EXAMPLES = {
  "Most starred repositories, last 30 days": `SELECT repo_name, count() AS stars
FROM github_events
WHERE event_type = 'WatchEvent'
  AND created_at >= toDateTime('{END}') - INTERVAL 30 DAY
  AND created_at < toDateTime('{END}')
GROUP BY repo_name
ORDER BY stars DESC
LIMIT 20`,
  "GitHub activity by year": `SELECT toYear(created_at) AS year, count() AS events, uniq(actor_login) AS developers
FROM github_events
WHERE created_at < toDateTime('{END}')
GROUP BY year
ORDER BY year`,
  "Pull requests by hour of day": `SELECT toHour(created_at) AS hour_utc, count() AS prs_opened
FROM github_events
WHERE event_type = 'PullRequestEvent' AND action = 'opened'
  AND created_at >= toDateTime('{END}') - INTERVAL 30 DAY
  AND created_at < toDateTime('{END}')
GROUP BY hour_utc
ORDER BY hour_utc`,
  "ClickHouse/ClickHouse stars by month": `SELECT toStartOfMonth(created_at) AS month, count() AS stars
FROM github_events
WHERE repo_name = 'ClickHouse/ClickHouse' AND event_type = 'WatchEvent'
GROUP BY month
ORDER BY month`,
};

function sqlPage(qs) {
  const t = renderToken;
  const end = health?.dataEnd || "2026-03-01 00:00:00";
  view.innerHTML = `
    <div class="page-head"><div><h1>SQL</h1><p class="lede">Run read-only ClickHouse SQL against <code>github_events</code>, 11 billion public events. Press <kbd>Ctrl</kbd> <kbd>Enter</kbd> to run.</p></div>
      <div><label class="sr-only" for="examples">Load an example query</label><select class="select" id="examples"><option value="">Load an example</option>${Object.keys(
        EXAMPLES
      )
        .map((k) => `<option>${esc(k)}</option>`)
        .join("")}</select></div></div>
    <div class="grid cols-sql"><section class="panel">
      <label class="sr-only" for="sql">Query</label>
      <textarea class="sql-editor" id="sql" spellcheck="false">${esc(qs.get("q") || EXAMPLES[Object.keys(EXAMPLES)[0]].replaceAll("{END}", end))}</textarea>
      <div class="filters mt"><button class="btn primary" id="run" type="button">Run query</button><span class="note">One SELECT statement, up to 1,000 rows. The data window ends at ${esc(end)} UTC.</span></div>
    </section>
    ${panel(
      "columns",
      "Columns",
      "Select one to insert it",
      `<ul class="columns">${COLUMNS.map(
        ([name, type, note]) =>
          `<li><button type="button" data-column="${name}"><span class="column-name">${name}</span><span class="column-type">${type}</span><span class="column-note">${esc(note)}</span></button></li>`
      ).join("")}</ul>`
    )}</div>
    <div id="sql-out" class="mt"></div>`;
  const editor = $("#sql");
  $$("[data-column]").forEach((b) =>
    b.addEventListener("click", () => {
      editor.setRangeText(b.dataset.column, editor.selectionStart, editor.selectionEnd, "end");
      editor.focus();
    })
  );
  $("#examples").addEventListener("change", (e) => {
    if (e.target.value) editor.value = EXAMPLES[e.target.value].replaceAll("{END}", end);
    e.target.value = "";
  });
  editor.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      run();
    } else if (e.key === "Tab") {
      e.preventDefault();
      editor.setRangeText("  ", editor.selectionStart, editor.selectionEnd, "end");
    }
  });
  $("#run").addEventListener("click", run);

  async function run() {
    const btn = $("#run");
    btn.disabled = true;
    disposeAll();
    $("#sql-out").innerHTML = panel("sql-result", "Results", "", loading(260));
    setAddress("#/sql?q=" + encodeURIComponent(editor.value));
    try {
      const r = await api("/sql", { sql: editor.value });
      if (t !== renderToken) return;
      $("#sql-out").innerHTML =
        `<section class="panel"><div class="panel-head"><h2>Results</h2><span class="note">Round trip ${fmt(r.wallMs)} ms</span></div>${resultBlock(r)}</section>`;
      paintResult($("#sql-out"), r, {});
    } catch (err) {
      if (t === renderToken) $("#sql-out").innerHTML = errorBlock(err.message);
    } finally {
      btn.disabled = false;
    }
  }
  if (qs.get("q")) run();
}

// Data coverage ----------------------------------------------------------------

const HEALTH_DOCS_URL = "https://github.com/techieRahul17/osphere/blob/main/docs/health-score.md";
const DATA_NOTES_URL = "https://github.com/techieRahul17/osphere/blob/main/docs/data-notes.md";
const day = (d) => date(`${d} 00:00:00`);
const shiftDay = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function dataCoverage() {
  view.innerHTML = `
    <div class="page-head"><div><h1>Data coverage</h1><p class="lede" id="coverage-lede">OSphere reads GH Archive, the public record of GitHub's event feed. How much that feed records has changed over time, and every number on this site depends on it.</p></div></div>
    <div class="readout" id="coverage-figures">${loading(84)}</div>
    ${panel("coverage-activity", "Stars and pull requests per week", "The last two years of the source, up to its newest event", `<div class="chart">${loading(320)}</div>`)}
    ${panel("coverage-events", "All events per week", "Pushes make up most of the feed", `<div class="chart chart-short">${loading(240)}</div>`)}
    ${panel("coverage-notes", "Known changes in the source", "", loading(120))}`;

  const t = renderToken;
  api("/coverage")
    .then(current(t, renderCoverage))
    .catch(
      current(t, (e) => {
        // One request feeds every panel, so report a failure once, in place of all of them.
        for (const panelEl of view.querySelectorAll(".panel")) panelEl.hidden = true;
        $("#coverage-figures").outerHTML = errorBlock(e.message, { retry: true });
      })
    );
}

function renderCoverage(c) {
  renderCoverageFigures(c);
  const x = c.weeks.map((w) => w.week);
  const marks = chartMarks(x, c.notes);
  lineChart($("#coverage-activity .chart"), {
    x,
    colors: [STAR, SERIES[0], SERIES[1]],
    series: [
      { name: "Stars", data: c.weeks.map((w) => w.stars) },
      { name: "Pull requests opened", data: c.weeks.map((w) => w.prs_opened) },
      { name: "Pull requests merged", data: c.weeks.map((w) => w.prs_merged) },
    ],
    marks,
  });
  lineChart($("#coverage-events .chart"), {
    x,
    colors: [SERIES[2], SERIES[5]],
    series: [
      { name: "All events", data: c.weeks.map((w) => w.events) },
      { name: "Pushes", data: c.weeks.map((w) => w.pushes) },
    ],
    marks,
  });
  $("#coverage-notes").innerHTML = `<ol class="source-notes">${c.notes
    .map(
      (n) =>
        `<li><span class="when">${n.to ? `${day(n.from)} to ${day(shiftDay(n.to, -1))}` : `From ${day(n.from)}`}</span><div><strong>${esc(n.title)}</strong><p>${esc(n.detail)}</p></div></li>`
    )
    .join("")}</ol>
    <p class="caveat">How each change was measured, with queries to check it: <a href="${DATA_NOTES_URL}" target="_blank" rel="noopener">data notes</a>.</p>`;
}

function renderCoverageFigures(c) {
  const endDay = c.end.slice(0, 10);
  const before = c.weeks.filter((w) => shiftDay(w.week, 7) <= endDay).at(-1);
  const latest = c.weeks.at(-1);
  $("#coverage-lede").textContent =
    `OSphere reads GH Archive, the public record of GitHub's event feed. Its newest event is from ${date(c.newest)}, ` +
    `but analytics windows end on ${date(c.end)}: after that the feed records far less, so counts are not comparable with earlier ones.`;
  if (!latest) {
    $("#coverage-figures").innerHTML = `<p class="empty">The source returned no events.</p>`;
    return;
  }
  $("#coverage-figures").innerHTML =
    (before ? figure(`stars in the week of ${day(before.week)}`, before.stars, { star: true }) : "") +
    figure(`stars in the week of ${day(latest.week)}`, latest.stars) +
    (before ? figure(`merged pull requests, week of ${day(before.week)}`, before.prs_merged) : "") +
    figure(`merged pull requests, week of ${day(latest.week)}`, latest.prs_merged);
  countUp($("#coverage-figures"));
}

// Roadmap ----------------------------------------------------------------------

function roadmap() {
  const all = PILLARS.flatMap((p) => p.features.map((f) => ({ ...f, area: p.name })));
  const live = all.filter((f) => f.status === "live").length;
  const released = VERSIONS.filter((v) => v.status === "released").at(-1);
  const versionProgress = (id) => {
    const features = all.filter((f) => f.release === id);
    const done = features.filter((f) => f.status === "live").length;
    return `<div class="progress"><div class="meter"><i style="width:${features.length ? (done / features.length) * 100 : 0}%"></i></div><span>${done} of ${features.length} features live</span></div>`;
  };
  let releaseFilter = "all";
  let statusFilter = "all";

  view.innerHTML = `
    <div class="page-head"><div><h1>Roadmap</h1><p class="lede">${all.length} features across ${PILLARS.length} areas. ${live} are live in ${released ? `version ${released.id}` : "the current build"}. Each version ships in three phases, released as alpha, beta and release-candidate tags.</p></div></div>
    <div class="versions">${VERSIONS.map(
      (
        v
      ) => `<div class="version ${v.status}"><span class="num">${v.id}</span><h3>${esc(v.name)}</h3><span class="state">${v.status === "released" ? `Released as v${v.id}.0` : v.status === "next" ? "In progress" : "Planned"}</span>${versionProgress(v.id)}
        <ol>${v.phases.map((p) => `<li>${esc(p.name)}</li>`).join("")}</ol></div>`
    ).join("")}</div>
    <section class="panel">
      <div class="panel-head"><h2>Features</h2>
        <div class="filters">
          <label class="sr-only" for="release-filter">Release</label>
          <select class="select" id="release-filter" style="width:auto"><option value="all">All releases</option>${VERSIONS.map((v) => `<option value="${v.id}">${v.id} ${esc(v.name)}</option>`).join("")}</select>
          <div class="segmented" role="group" aria-label="Status" id="status-filter"><button data-s="all" aria-pressed="true">All</button><button data-s="live" aria-pressed="false">Live</button><button data-s="planned" aria-pressed="false">Planned</button></div>
        </div></div>
      <div id="feature-table"></div>
    </section>`;

  const paint = () => {
    const rows = all.filter(
      (f) =>
        (releaseFilter === "all" || f.release === releaseFilter) &&
        (statusFilter === "all" || f.status === statusFilter)
    );
    $("#feature-table").innerHTML = rows.length
      ? `<div class="table-wrap" style="max-height:none"><table><thead><tr><th scope="col">Feature</th><th scope="col">Area</th><th scope="col">Release</th><th scope="col">Priority</th><th scope="col">Status</th><th scope="col">What it does</th></tr></thead><tbody>${rows
          .map(
            (f) =>
              `<tr><td style="font-weight:500;white-space:nowrap">${esc(f.name)}</td><td class="note" style="white-space:nowrap">${esc(f.area)}</td><td>${f.release}</td><td>${f.priority}</td><td><span class="badge${f.status === "live" ? " live" : ""}">${f.status === "live" ? "Live" : "Planned"}</span></td><td class="muted">${esc(f.desc)}</td></tr>`
          )
          .join("")}</tbody></table></div>`
      : `<p class="empty">No features match these filters.</p>`;
  };
  $("#release-filter").addEventListener("change", (e) => {
    releaseFilter = e.target.value;
    paint();
  });
  $$("#status-filter button").forEach((b) =>
    b.addEventListener("click", () => {
      statusFilter = b.dataset.s;
      $$("#status-filter button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      paint();
    })
  );
  paint();
}

// Command palette --------------------------------------------------------------

const palette = $("#palette");
const pInput = $("#palette-input");
const pList = $("#palette-list");
let pItems = [];
let pSel = 0;
let pTimer;
let pSeq = 0;
let lastFocus = null;

function openPalette() {
  lastFocus = document.activeElement;
  palette.hidden = false;
  pInput.value = "";
  pSel = 0;
  renderPalette({});
  pInput.focus();
}
function closePalette() {
  palette.hidden = true;
  lastFocus?.focus?.();
}

function staticItems(q) {
  const s = q.trim();
  const items = [];
  if (/^[\w.-]+\/[\w.-]+$/.test(s)) items.push({ label: `Open repository ${s}`, hint: "Repository", go: repoHref(s) });
  if (s.split(/\s+/).length >= 3)
    items.push({ label: `Ask: ${s}`, hint: "Question", go: "#/ask?q=" + encodeURIComponent(s) });
  if (/^[\w-]{2,}$/.test(s)) items.push({ label: `Open developer ${s}`, hint: "Developer", go: devHref(s) });
  const pages = [
    ["Explore", "#/"],
    ["Ask", "#/ask"],
    ["Compare repositories", "#/compare"],
    ["SQL", "#/sql"],
    ["Data coverage", "#/data"],
    ["Roadmap", "#/roadmap"],
  ]
    .filter(([label]) => !s || label.toLowerCase().includes(s.toLowerCase()))
    .map(([label, go]) => ({ label, hint: "Page", go }));
  return [...items, ...pages];
}

function renderPalette(results, searching = false) {
  pItems = staticItems(pInput.value);
  let html = pItems.map((it, i) => item(it, i)).join("");
  const groups = [
    [
      "Repositories",
      (results.repos || []).map((r) => ({
        icon: avatar(ownerOf(r.name)),
        label: r.name,
        hint: `${compact(r.stars)} stars`,
        go: repoHref(r.name),
      })),
    ],
    [
      "Developers",
      (results.developers || []).map((d) => ({
        icon: avatar(d.name, "round"),
        label: d.name,
        hint: `${compact(d.prs)} PRs`,
        go: devHref(d.name),
      })),
    ],
  ];
  for (const [name, list] of groups) {
    if (!list.length) continue;
    html += `<li class="group" role="presentation">${name}</li>`;
    for (const it of list) {
      pItems.push(it);
      html += item(it, pItems.length - 1);
    }
  }
  if (searching) html += `<li class="group" role="presentation">Searching</li>`;
  pSel = Math.min(pSel, Math.max(0, pItems.length - 1));
  pList.innerHTML = html;
  markSelected();

  function item(it, i) {
    return `<li role="option" id="opt-${i}" data-i="${i}" aria-selected="false">${it.icon || ""}<span class="label">${esc(it.label)}</span><span class="hint">${esc(it.hint)}</span></li>`;
  }
}

function markSelected() {
  $$("li[data-i]", pList).forEach((li) => li.setAttribute("aria-selected", String(Number(li.dataset.i) === pSel)));
  pInput.setAttribute("aria-activedescendant", `opt-${pSel}`);
  $(`li[data-i="${pSel}"]`, pList)?.scrollIntoView({ block: "nearest" });
}

function choose(i) {
  const it = pItems[i];
  if (!it) return;
  palette.hidden = true;
  location.hash = it.go;
}

function searchPalette() {
  clearTimeout(pTimer);
  const q = pInput.value.trim();
  pSel = 0;
  if (q.length < 2) return renderPalette({});
  renderPalette({}, true);
  const seq = ++pSeq;
  pTimer = setTimeout(() => {
    api("/search?q=" + encodeURIComponent(q))
      .then((r) => seq === pSeq && renderPalette(r))
      .catch(() => seq === pSeq && renderPalette({}));
  }, 200);
}

pInput.addEventListener("input", searchPalette);
pInput.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") {
    e.preventDefault();
    pSel = Math.min(pItems.length - 1, pSel + 1);
    markSelected();
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    pSel = Math.max(0, pSel - 1);
    markSelected();
  } else if (e.key === "Enter") {
    e.preventDefault();
    choose(pSel);
  } else if (e.key === "Escape") closePalette();
});
pList.addEventListener("click", (e) => {
  const li = e.target.closest("li[data-i]");
  if (li) choose(Number(li.dataset.i));
});
palette.addEventListener("click", (e) => e.target === palette && closePalette());
$("#open-palette").addEventListener("click", openPalette);
addEventListener("keydown", (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "");
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (palette.hidden) openPalette();
    else closePalette();
  } else if (e.key === "/" && !typing && palette.hidden) {
    e.preventDefault();
    openPalette();
  }
});
if (/Mac|iPhone|iPad/.test(navigator.userAgent)) $("#palette-key").textContent = "Cmd K";

// Status -----------------------------------------------------------------------

async function loadHealth() {
  try {
    health = await api("/health");
    const ch = $("#status-ch");
    ch.className = "status " + (health.clickhouse.ok ? "ok" : "bad");
    ch.querySelector("span").textContent = health.clickhouse.ok
      ? `ClickHouse, ${health.clickhouse.latencyMs} ms`
      : "ClickHouse unreachable";
    ch.title = health.clickhouse.error || health.clickhouse.url;
    const ai = $("#status-ai");
    ai.className = "status " + (health.ai.enabled ? "ok" : "warn");
    ai.querySelector("span").textContent = health.ai.enabled
      ? "Assistant model connected"
      : "Assistant on built-in rules";
    ai.title = health.ai.reason || health.ai.model;
    $("#status-data").textContent = `Data through ${lastIncludedDay(health.dataEnd)}`;
    $("#status-data").title = `Analytics windows end at ${health.dataEnd} UTC.`;
    $("#status-version").textContent = `Version ${health.version}`;
  } catch {
    $("#status-ch").className = "status bad";
    $("#status-ch").querySelector("span").textContent = "Server unreachable";
  }
}

installAvatarFallback();
// "Try again" on any failed panel reloads the current page.
document.addEventListener("click", (e) => {
  if (e.target.closest?.("[data-retry]")) route();
});
addEventListener("hashchange", route);
loadHealth();
route();
