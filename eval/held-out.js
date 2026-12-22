// Held-out questions: other wordings and other combinations than eval/questions.js.
// They were written before the built-in rules were extended. Do not read them while changing the rules or the
// prompt: a change that lifts only eval/questions.js has learned the test, and this set shows it.
import { collector, definitions } from "./definitions.js";

export function heldOutQuestions(end) {
  const d = definitions(end);
  const { IS, all, last, between, y2024, y2025, jan26, inRepo, from, count, topRepos, topPeople, by, month, day } = d;
  const { list, add } = collector("held-");
  const dec25 = between("2025-12-01", "2026-01-01");
  const y2023 = between("2023-01-01", "2024-01-01");

  add("rank", "rank", [
    ["what are the hottest repos right now by stars, last 3 days", topRepos(IS.stars, last(3))],
    [
      "List 15 repositories with the highest number of new stars in the past 60 days",
      topRepos(IS.stars, last(60)),
      { limit: 15 },
    ],
    ["Which project picked up the most stars during December 2025?", topRepos(IS.stars, dec25), { limit: 1 }],
    ["repos ranked by forks in 2024", topRepos(IS.forks, y2024)],
    [
      "Who are the top ten repos for new pull requests in the past two weeks?",
      topRepos(IS.prs, last(14)),
      { limit: 10 },
    ],
    ["Which repo opened the most issues in 2025?", topRepos(IS.issues, y2025), { limit: 1 }],
    ["Highest number of releases by repository in 2025", topRepos(IS.releases, y2025)],
    ["Give me the 3 repos with the most merged PRs in the last 60 days", topRepos(IS.merged, last(60)), { limit: 3 }],
    ["Most commented repositories, last 30 days", topRepos(IS.comments, last(30))],
    ["Where did code review happen the most last week?", topRepos(IS.reviews, last(7))],
    ["What are the most pushed-to repositories of January 2026?", topRepos(IS.pushes, jan26)],
    [
      "Which repos attracted the largest number of distinct contributors over the last 90 days?",
      d.crowd(last(90)),
      { tolerance: 0.03 },
    ],
  ]);
  add("people", "rank", [
    ["Name the 5 most prolific pull request authors of the last 60 days", topPeople(IS.prs, last(60)), { limit: 5 }],
    ["Humans with the most code reviews in January 2026", topPeople(IS.reviews, jan26)],
    ["who files the most bugs/issues? last 30 days", topPeople(IS.issues, last(30))],
    [
      "Whose pull requests get merged in facebook/react the most? count PRs opened per person in 2024",
      topPeople(IS.prs, inRepo("facebook/react"), y2024),
    ],
    [
      "golang/go: top 10 issue openers in the last 365 days",
      topPeople(IS.issues, inRepo("golang/go"), last(365)),
      { limit: 10 },
    ],
    [
      "List the most active reviewers of vercel/next.js for 2025",
      topPeople(IS.reviews, inRepo("vercel/next.js"), y2025),
    ],
    [
      "Which person commented most in rust-lang/rust during the past 90 days?",
      topPeople(IS.comments, inRepo("rust-lang/rust"), last(90)),
      { limit: 1 },
    ],
  ]);
  add("total", "scalar", [
    ["golang/go star count", count(IS.stars, inRepo("golang/go"), all)],
    ["How often was vuejs/core forked in 2025?", count(IS.forks, inRepo("vuejs/core"), y2025)],
    ["Tell me the number of merged PRs in golang/go for January 2026", count(IS.merged, inRepo("golang/go"), jan26)],
    [
      "How many new issues in pytorch/pytorch in the past 14 days?",
      count(IS.issues, inRepo("pytorch/pytorch"), last(14)),
    ],
    ["In 2023, how many stars did pytorch/pytorch receive?", count(IS.stars, inRepo("pytorch/pytorch"), y2023)],
    [
      "Did zed-industries/zed publish many releases in the last 90 days? Give the count.",
      count(IS.releases, inRepo("zed-industries/zed"), last(90)),
    ],
    [
      "Count the comments on issues in microsoft/vscode over the last 30 days",
      count(IS.comments, inRepo("microsoft/vscode"), last(30)),
    ],
    ["how many pushes to torvalds/linux in the last 365 days", count(IS.pushes, inRepo("torvalds/linux"), last(365))],
    ["How many closed issues in rust-lang/rust in 2025?", count(IS.closedIssues, inRepo("rust-lang/rust"), y2025)],
    [
      "How many distinct contributors did pytorch/pytorch have in 2024?",
      d.people(inRepo("pytorch/pytorch"), y2024),
      { tolerance: 0.03 },
    ],
    ["Overall number of stars on GitHub in 2025", count(IS.stars, y2025)],
    ["How many reviews were written across GitHub in the last 7 days?", count(IS.reviews, last(7))],
    ["How many comments did @gaearon write in 2025?", count(IS.comments, d.actor("gaearon"), y2025)],
    ["How many times did user torvalds push in January 2026?", count(IS.pushes, d.actor("torvalds"), jan26)],
  ]);
  add("series", "set", [
    ["plot stars by month for golang/go since the beginning", by(month, IS.stars, inRepo("golang/go"), all)],
    ["Chart daily forks of pytorch/pytorch in January 2026", by(day, IS.forks, inRepo("pytorch/pytorch"), jan26)],
    ["yearly number of issues opened in golang/go", by("toYear(created_at)", IS.issues, inRepo("golang/go"), all)],
    ["merged PRs per month, rust-lang/rust, 2024", by(month, IS.merged, inRepo("rust-lang/rust"), y2024)],
    [
      "Trend of new stars per day for zed-industries/zed, past 30 days",
      by(day, IS.stars, inRepo("zed-industries/zed"), last(30)),
    ],
    ["GitHub-wide issues closed each day in the last 30 days", by(day, IS.closedIssues, last(30))],
    ["Pushes per day across GitHub in January 2026", by(day, IS.pushes, jan26)],
    [
      "How many forks per year did facebook/react get?",
      by("toYear(created_at)", IS.forks, inRepo("facebook/react"), all),
    ],
    ["Month by month reviews in microsoft/vscode for 2025", by(month, IS.reviews, inRepo("microsoft/vscode"), y2025)],
  ]);
  add("split", "set", [
    ["golang/go activity by event type during 2025", by(d.type, inRepo("golang/go"), y2025)],
    [
      "At what hour of the day do people open issues? Last 30 days, all of GitHub",
      by("toHour(created_at)", IS.issues, last(30)),
    ],
    [
      "Which weekdays see the most stars for vuejs/core? last 365 days",
      by("toDayOfWeek(created_at)", IS.stars, inRepo("vuejs/core"), last(365)),
    ],
    [
      "golang/go versus rust-lang/rust, issues opened in the last 90 days",
      d.among(["golang/go", "rust-lang/rust"], IS.issues, last(90)),
    ],
    [
      "Forks in 2025: vuejs/core vs sveltejs/svelte vs facebook/react",
      d.among(["vuejs/core", "sveltejs/svelte", "facebook/react"], IS.forks, y2025),
    ],
    [
      "Is ollama/ollama or openclaw/openclaw getting more stars in the last 7 days?",
      d.among(["ollama/ollama", "openclaw/openclaw"], IS.stars, last(7)),
    ],
  ]);
  add("scope", "rank", [
    [
      "Top 5 microsoft repos by pull requests opened in 2025",
      topRepos(IS.prs, d.owned("microsoft"), y2025),
      { limit: 5 },
    ],
    ["Most starred projects from the google org in January 2026", topRepos(IS.stars, d.owned("google"), jan26)],
    [
      "What repos has @gaearon been commenting on in the last 365 days?",
      topRepos(IS.comments, d.actor("gaearon"), last(365)),
    ],
    [
      "Which day saw the most forks across GitHub in the last 30 days?",
      `${by(day, IS.forks, last(30))} ORDER BY value DESC`,
      { limit: 1 },
    ],
  ]);
  add("ratio", "scalar", [
    [
      "What percent of closed pull requests were merged in facebook/react in 2024?",
      `SELECT 100 * countIf(${IS.merged}) / count() AS value ${from(`${inRepo("facebook/react")} AND event_type = 'PullRequestEvent' AND action IN ('closed', 'merged') AND ${y2024}`)}`,
      { percent: true },
    ],
    [
      "How many issues were opened for every issue closed in microsoft/vscode over the last 90 days?",
      `SELECT countIf(${IS.issues}) / countIf(${IS.closedIssues}) AS value ${from(`${inRepo("microsoft/vscode")} AND ${last(90)}`)}`,
      { tolerance: 0.01 },
    ],
  ]);
  add("not-in-data", "decline", [
    ["Rust projects with the most stars in the last 7 days", null, { says: "language|rust" }],
    ["What is the average salary of maintainers of vuejs/core?", null, { says: "salar|pay" }],
    ["How many npm installs did sveltejs/svelte have last month?", null, { says: "install|download|npm" }],
    ["Where do the contributors of rust-lang/rust live?", null, { says: "location|live|country|where" }],
  ]);
  return list;
}
