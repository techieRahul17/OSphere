// User journeys through the web app. External avatar requests are blocked, which also exercises the fallback.
/* global document, innerWidth */
import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route(/https:\/\/(github\.com|avatars\.githubusercontent\.com)\//, (route) => route.abort());
  page.errors = [];
  page.on("pageerror", (err) => page.errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error" && !/Failed to load resource/.test(msg.text())) page.errors.push(msg.text());
  });
});

test.afterEach(async ({ page }) => {
  expect(page.errors, "no script errors or CSP violations").toEqual([]);
});

test("explore shows the activity readout, trending repositories and rising owners", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Explore - OSphere");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Open-source activity");
  await expect(page.locator("#pulse-figures .figure")).toHaveCount(6);
  await expect(page.locator("#pulse-figures .figure.star .label")).toHaveText("new stars");
  await expect(page.locator("#pulse-figures .figure.star .value")).toHaveText("109,271");
  await expect(page.locator("#trending tbody tr")).toHaveCount(2);
  await expect(page.locator("#owners .list a").first()).toContainText("openclaw");
  await expect(page.locator("#status-ch")).toContainText("ClickHouse");
  await expect(page.locator("#status-ai")).toHaveText("Assistant on built-in rules");
  await expect(page.locator("#status-version")).toHaveText(/^Version \d+\.\d+\.\d+/);
});

test("trending range buttons switch the window", async ({ page }) => {
  await page.goto("/");
  const group = page.getByRole("group", { name: "Time range" });
  await expect(group.getByRole("button", { name: "7 days" })).toHaveAttribute("aria-pressed", "true");
  await group.getByRole("button", { name: "30 days" }).click();
  await expect(group.getByRole("button", { name: "30 days" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#trend-note")).toContainText("30 days to 1 Mar 2026");
});

test("a trending row opens the repository page, which can be summarized", async ({ page }) => {
  await page.goto("/");
  await page.locator("#trending tbody tr").nth(1).click();
  await expect(page).toHaveURL(/#\/repo\/facebook\/react$/);
  await expect(page.locator("#repo-figures .figure")).toHaveCount(6);
  await expect(page.locator("#repo-figures")).toContainText("290,257");
  await expect(page.locator("#repo-figures")).toContainText("66% merged");
  await expect(page.locator("#contributors tbody tr")).toHaveCount(1);
  await expect(page.locator("#stars canvas")).toHaveCount(1);

  await page.getByRole("button", { name: "Summarize" }).click();
  const summary = page.locator("#summary .summary");
  await expect(summary.locator("strong")).toHaveText(["Momentum.", "Community.", "Delivery.", "Watch."]);
  await expect(page.locator("#summary .mode")).toContainText("built-in rules");
});

test("repository names are corrected to their canonical casing", async ({ page }) => {
  await page.goto("/#/repo/FACEBOOK/React");
  await expect(page).toHaveURL(/#\/repo\/facebook\/react$/);
});

test("an unknown repository explains what to do next", async ({ page }) => {
  await page.goto("/#/repo/nobody/nothing");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("No public activity for nobody/nothing");
});

test("avatars that fail to load become initials", async ({ page }) => {
  await page.goto("/#/repo/facebook/react");
  await expect(page.locator(".entity span.avatar")).toHaveText("F");
});

test("the developer page shows totals, rhythm and repositories", async ({ page }) => {
  await page.goto("/#/dev/gaearon");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("gaearon");
  await expect(page.locator("#dev-figures")).toContainText("7,400");
  await expect(page.locator("#dev-repos .list a")).toHaveCount(1);
  await page.goto("/#/dev/ghost");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("No public activity for ghost");
});

test("the command palette opens with Ctrl K and navigates", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Control+k");
  const input = page.getByRole("combobox");
  await expect(input).toBeFocused();
  await input.fill("facebook/react");
  await expect(page.getByRole("option").first()).toContainText("Open repository facebook/react");
  await input.press("Enter");
  await expect(page).toHaveURL(/#\/repo\/facebook\/react$/);
  await expect(page.locator("#palette")).toBeHidden();

  await page.keyboard.press("/");
  await expect(input).toBeFocused();
  await input.fill("rea");
  await expect(page.getByRole("option", { name: /facebook\/react/ }).last()).toBeVisible();
  await input.press("Escape");
  await expect(page.locator("#palette")).toBeHidden();
});

test("asking from Explore shows an answer, a chart hint and the SQL", async ({ page }) => {
  await page.goto("/");
  await page
    .getByPlaceholder("Ask about stars, pull requests, issues or contributors")
    .fill("Most forked repositories in the last 7 days");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page).toHaveURL(/#\/ask\?q=Most%20forked/);
  await expect(page.locator("#answer h2").first()).toHaveText("Most forked repositories in the last 7 days");
  await expect(page.locator("#answer table tbody tr")).toHaveCount(2);
  await expect(page.locator("#answer .code")).toContainText("ForkEvent");
  await expect(page.locator("#answer .mode")).toContainText("built-in rules");
  await expect(page.locator("#answer .stats")).toContainText("rows read");

  await page.getByRole("link", { name: "Open in SQL page" }).click();
  await expect(page).toHaveURL(/#\/sql\?q=/);
  await expect(page.locator("#sql")).toHaveValue(/ForkEvent/);
});

test("example questions run with one click", async ({ page }) => {
  await page.goto("/#/ask");
  await page.getByRole("button", { name: "Top contributors to facebook/react" }).click();
  await expect(page.locator("#answer h2").first()).toHaveText("Top contributors to facebook/react");
});

test("the SQL page runs queries with Ctrl Enter and shows readable errors", async ({ page }) => {
  await page.goto("/#/sql");
  const editor = page.locator("#sql");
  await editor.fill("SELECT nope");
  await editor.press("Control+Enter");
  await expect(page.locator("#sql-out .error")).toContainText("Missing columns");

  await editor.fill("DROP TABLE github_events");
  await page.getByRole("button", { name: "Run query" }).click();
  await expect(page.locator("#sql-out .error")).toContainText("Only SELECT queries can run here");

  await page.locator("#examples").selectOption({ index: 1 });
  await expect(editor).toHaveValue(/WatchEvent/);
  await page.getByRole("button", { name: "Run query" }).click();
  await expect(page.locator("#sql-out table tbody tr")).toHaveCount(2);
  await expect(page.locator("#sql-out tbody a").first()).toHaveAttribute("href", "#/repo/facebook/react");
});

test("compare starts with three repositories and validates additions", async ({ page }) => {
  await page.goto("/#/compare");
  await expect(page.locator("#picked span")).toHaveCount(3);
  await expect(page.locator("#scorecard th")).toHaveCount(4);
  await expect(page.locator("#scorecard td.lead").first()).toBeVisible();

  await page.getByRole("button", { name: "Remove vuejs/vue" }).click();
  await expect(page.locator("#picked span")).toHaveCount(2);
  await expect(page).toHaveURL(/repos=facebook%2Freact,sveltejs%2Fsvelte/);

  await page.getByPlaceholder("owner/name").fill("not a repo");
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.locator("#toast")).toContainText("owner/name");

  await page.getByPlaceholder("owner/name").fill("https://github.com/vuejs/core");
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.locator("#picked span")).toHaveCount(3);
});

test("Ask shows what the rules could not do, and a corrected query with its first error", async ({ page }) => {
  await page.goto("/#/ask?q=" + encodeURIComponent("Will it rain tomorrow?"));
  await expect(page.locator(".notice")).toContainText("did not recognize this question");
  await page.route("**/api/ask", async (route) => {
    const body = await (await route.fetch()).json();
    await route.fulfill({ json: { ...body, corrected: { sql: "SELECT nope", error: "Missing columns: 'nope'" } } });
  });
  await page.goto("/#/ask?q=" + encodeURIComponent("Most forked repositories in the last 7 days"));
  await page.getByText("The first query was rejected and corrected once").click();
  await expect(page.locator(".corrected")).toContainText("Missing columns: 'nope'");
});

test("the roadmap lists versions and filters features", async ({ page }) => {
  await page.goto("/#/roadmap");
  await expect(page.locator(".version")).toHaveCount(7);
  await expect(page.locator(".version.released .num")).toHaveText(["0.1", "0.3"]);
  await page.getByRole("group", { name: "Status" }).getByRole("button", { name: "Live" }).click();
  const badges = page.locator("#feature-table .badge");
  await expect(badges.first()).toHaveText("Live");
  expect(await badges.filter({ hasText: "Planned" }).count()).toBe(0);
  await page.locator("#release-filter").selectOption("0.4");
  await expect(page.locator("#feature-table")).toContainText("No features match");
});

test("the old features address redirects to the roadmap, unknown pages say so", async ({ page }) => {
  await page.goto("/#/features");
  await expect(page).toHaveURL(/#\/roadmap$/);
  await page.goto("/#/nowhere");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page does not exist");
});

test("every page has one main heading and keyboard-reachable navigation", async ({ page }) => {
  for (const hash of ["#/", "#/ask", "#/compare", "#/sql", "#/roadmap", "#/repo/facebook/react", "#/dev/gaearon"]) {
    await page.goto("/" + hash);
    await expect(page.locator("main h1")).toHaveCount(1);
  }
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
});

test("a failed panel offers Try again, which reloads it", async ({ page }) => {
  let failures = 1;
  await page.route("**/api/trending*", (route) =>
    failures-- > 0
      ? route.fulfill({
          status: 503,
          contentType: "application/json",
          body: '{"error":"ClickHouse is not reachable."}',
        })
      : route.continue()
  );
  await page.goto("/");
  const alert = page.locator("#trending").getByRole("alert");
  await expect(alert).toContainText("ClickHouse is not reachable.");
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("#trending tbody tr")).toHaveCount(2);
});

test("charts have a text alternative for screen readers", async ({ page }) => {
  await page.goto("/#/repo/facebook/react");
  const chart = page.locator("#stars .chart");
  await expect(chart).toHaveAttribute("role", "img");
  await expect(chart).toHaveAttribute(
    "aria-label",
    /^Star history from \d{4}-\d{2} to \d{4}-\d{2}: [\d,]+ stars in total/
  );
});

test("the data page shows coverage over time and the known source changes", async ({ page }) => {
  await page.goto("/");
  await page.locator("#status-data").click();
  await expect(page).toHaveURL(/#\/data$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Data coverage");
  await expect(page.locator("nav a[data-nav='data']")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#coverage-lede")).toContainText("analytics windows end on 1 Mar 2026");
  await expect(page.locator("#coverage-figures .figure .value").first()).toHaveText("640,000");
  await expect(page.locator("#coverage-figures .figure .label").first()).toHaveText("stars in the week of 16 Feb 2026");
  await expect(page.locator("#coverage-activity .chart")).toHaveAttribute("aria-label", /^Line chart from 2026-02-16/);
  await expect(page.locator(".source-notes li")).toHaveCount(3);
  await expect(page.locator(".source-notes li").nth(1)).toContainText("9 Oct 2025 to 1 Dec 2025");
});

test("the day dial can be read with the keyboard and by pointing at an hour", async ({ page }) => {
  await page.goto("/");
  const dial = page.getByRole("slider", { name: "Activity by hour of the day" });
  await expect(dial).toHaveAttribute("aria-valuetext", /^All 24 hours: [\d,]+ events/);
  await expect(page.locator("#dial-label")).toHaveText("in 24 hours");
  await dial.press("ArrowLeft");
  await expect(page.locator("#dial-label")).toHaveText("23:00 to 00:00 UTC");
  await dial.press("ArrowRight");
  await expect(dial).toHaveAttribute("aria-valuetext", /^00:00 to 01:00 UTC: /);
  await dial.press("Escape");
  await expect(page.locator("#dial-label")).toHaveText("in 24 hours");
  await page.locator('.dial-hour[data-h="6"] .dial-hit').hover();
  await expect(page.locator("#dial-label")).toHaveText("06:00 to 07:00 UTC");
});

test("selecting a column inserts it at the cursor in the SQL editor", async ({ page }) => {
  await page.goto("/#/sql");
  const editor = page.locator("#sql");
  await editor.fill("SELECT ");
  await page.getByRole("button", { name: /^repo_name/ }).click();
  await expect(editor).toHaveValue("SELECT repo_name");
  await expect(editor).toBeFocused();
});

test("on a phone every page fits the screen and the navigation stays at the bottom", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const hash of ["#/", "#/ask", "#/compare", "#/sql", "#/data", "#/roadmap", "#/repo/facebook/react"]) {
    await page.goto("/" + hash);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(page.locator("main .loading")).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow, `${hash} scrolls sideways`).toBeLessThanOrEqual(0);
  }
  const nav = await page.getByRole("navigation", { name: "Main" }).boundingBox();
  expect(Math.round(nav.y + nav.height)).toBe(812);
});

test("the repository page shows review and merge times with the sample behind them", async ({ page }) => {
  await page.goto("/#/repo/facebook/react");
  const merge = page.locator("#merge-time");
  await expect(merge.locator(".headline")).toContainText("14 hours median over the last 12 months");
  await expect(merge.locator(".caveat")).toContainText("214 of 860 merged pull requests");
  await expect(merge.getByRole("img")).toHaveAttribute("aria-label", /latest measured median is 7 hours, in 2026-02/);
  await expect(page.locator("#review-time .headline")).toContainText("3.4 hours");
});

test("the repository page shows how few people the merged work rests on", async ({ page }) => {
  await page.goto("/#/repo/facebook/react");
  const panel = page.locator("#bus-factor");
  await expect(panel.locator(".headline")).toContainText("2 people opened half of the merged pull requests");
  await expect(panel.getByRole("img")).toHaveAttribute("aria-label", /top person opened 34%/);
  await panel.getByRole("link", { name: "gaearon" }).click();
  await expect(page).toHaveURL(/#\/dev\/gaearon$/);
});

test("the health score shows its parts, and its query opens on the SQL page", async ({ page }) => {
  await page.goto("/#/repo/facebook/react");
  const panel = page.locator("#health");
  await expect(panel.locator(".headline")).toContainText("39 out of 100, from 4 of 5 parts");
  await expect(panel.getByRole("row", { name: /Release frequency/ })).toContainText("Not counted");
  await panel.getByRole("link", { name: "open the query" }).click();
  await expect(page).toHaveURL(/#\/sql\?q=/);
  await expect(page.locator("textarea").first()).toHaveValue(/release_days_before/);
});

test("the star check runs on request and compares with all of GitHub", async ({ page }) => {
  await page.goto("/#/repo/facebook/react");
  const panel = page.locator("#star-accounts");
  await panel.getByRole("button", { name: "Check the stars" }).click();
  await expect(panel.locator(".headline")).toContainText("42% of the stars in 12 months");
  await expect(panel.locator(".finding")).toContainText("Jan 2026 (60% of 350 stars)");
  await expect(panel.getByRole("img")).toHaveAttribute("aria-label", /against 5% across GitHub/);
});

test("the repository page lists releases with the work between them", async ({ page }) => {
  await page.goto("/#/repo/facebook/react");
  const panel = page.locator("#releases");
  await expect(panel.locator(".headline")).toContainText("61 days between releases");
  await expect(panel.getByRole("row", { name: /v19\.0\.3, v19\.1\.4, v19\.2\.2 and 2 more/ })).toContainText("6");
  await expect(panel).not.toContainText("rc.1");
});

test("the comparison can start every repository at its first month, and the address keeps the choice", async ({
  page,
}) => {
  await page.goto("/#/compare?repos=facebook/react,vuejs/core");
  await expect(page.locator("#race canvas")).toBeVisible();
  await page.getByRole("button", { name: "By age" }).click();
  await expect(page.locator("#race .caveat")).toContainText("Month 1 is the first month with a star");
  await expect(page).toHaveURL(/align=age/);
  await page.reload();
  await expect(page.getByRole("button", { name: "By age" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "By date" }).click();
  await expect(page.locator("#race .caveat")).toHaveCount(0);
  await expect(page).not.toHaveURL(/align/);
});

test("the repository page ranks activity among similar repositories", async ({ page }) => {
  await page.goto("/#/repo/facebook/react");
  const panel = page.locator("#peers");
  await expect(panel.getByRole("row", { name: /New stars/ })).toContainText("75%");
  await expect(panel.locator(".caveat")).toContainText("80,000 to 400,000 stars, first starred from 2012 to 2016");
});
