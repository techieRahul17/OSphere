// Reference questions for the assistant, each with a query that gives the right answer.
// Write reference queries by hand from the definitions in server/ai/index.js, never by copying what the assistant
// produced. docs/evaluation.md explains the kinds and how answers are compared.
import { collector, definitions } from "./definitions.js";

/** The reference questions for windows that finish at `end`. */
export function referenceQuestions(end) {
  const {
    IS,
    all,
    last,
    y2024,
    y2025,
    jan26,
    feb26,
    inRepo,
    from,
    count,
    topRepos,
    topPeople,
    by,
    month,
    day,
    type,
    crowd,
    people,
    among,
    owned,
    actor,
  } = definitions(end);
  const { list, add } = collector();
  add("top-starred", "rank", [
    ["Which repositories gained the most stars in the last 30 days?", topRepos(IS.stars, last(30))],
    ["Most starred repos this past week", topRepos(IS.stars, last(7))],
    ["top 5 repositories by new stars in the last 7 days", topRepos(IS.stars, last(7)), { limit: 5 }],
    [
      "What are the 10 fastest growing projects by stars over the past 90 days?",
      topRepos(IS.stars, last(90)),
      { limit: 10 },
    ],
    ["Show me the repos that got the most stars in the last 24 hours", topRepos(IS.stars, last(1))],
    ["Which projects received the most stars in January 2026?", topRepos(IS.stars, jan26)],
    ["Repositories with the most stars gained in 2025", topRepos(IS.stars, y2025)],
    ["Which repository got the most stars in the last 2 weeks?", topRepos(IS.stars, last(14)), { limit: 1 }],
  ]);
  add("top-forked", "rank", [
    ["Most forked repositories in the last 7 days", topRepos(IS.forks, last(7))],
    [
      "Which repos were forked most in the past month?",
      topRepos(IS.forks, last(30)),
      { accept: [topRepos(IS.forks, feb26)] },
    ],
    ["Top 10 repositories by forks in the last 90 days", topRepos(IS.forks, last(90)), { limit: 10 }],
    ["What projects had the most new forks in January 2026?", topRepos(IS.forks, jan26)],
    ["Give me the three most forked repos of the last 24 hours", topRepos(IS.forks, last(1)), { limit: 3 }],
  ]);
  add("top-prs", "rank", [
    ["Which repos had the most pull requests opened in the last 30 days?", topRepos(IS.prs, last(30))],
    ["Top 10 repositories by opened PRs in the last week", topRepos(IS.prs, last(7)), { limit: 10 }],
    ["Where were the most pull requests opened in January 2026?", topRepos(IS.prs, jan26)],
    ["Repositories with the most new PRs over the past 90 days", topRepos(IS.prs, last(90))],
    ["busiest repositories by pull requests opened in the last 24 hours", topRepos(IS.prs, last(1))],
  ]);
  add("top-merged", "rank", [
    ["Which repositories merged the most pull requests in the last 30 days?", topRepos(IS.merged, last(30))],
    ["Top 5 repos by merged PRs in the past week", topRepos(IS.merged, last(7)), { limit: 5 }],
    ["Most merged pull requests by repository in January 2026", topRepos(IS.merged, jan26)],
    ["Where did the most pull requests get merged in the last 14 days?", topRepos(IS.merged, last(14))],
    ["Repositories ranked by number of merged pull requests, last 24 hours", topRepos(IS.merged, last(1))],
  ]);
  add("top-issues", "rank", [
    [
      "Which repositories had the most new issues last month?",
      topRepos(IS.issues, last(30)),
      { accept: [topRepos(IS.issues, feb26)] },
    ],
    ["Top 10 repos by issues opened in the last 7 days", topRepos(IS.issues, last(7)), { limit: 10 }],
    ["Where are people opening the most issues over the last 90 days?", topRepos(IS.issues, last(90))],
    ["Which repos closed the most issues in the last 30 days?", topRepos(IS.closedIssues, last(30))],
    ["Top 5 repositories by closed issues in the past week", topRepos(IS.closedIssues, last(7)), { limit: 5 }],
  ]);
  add("top-other", "rank", [
    ["Which repositories published the most releases in the last 30 days?", topRepos(IS.releases, last(30))],
    ["Top 10 repos by number of releases in the past week", topRepos(IS.releases, last(7)), { limit: 10 }],
    ["Which repositories received the most issue comments in the last 7 days?", topRepos(IS.comments, last(7))],
    ["Repos with the most pull request reviews in the last 30 days", topRepos(IS.reviews, last(30))],
    ["Which repositories had the most pushes in the last 7 days?", topRepos(IS.pushes, last(7))],
  ]);
  add("top-crowd", "rank", [
    ["Which repositories had the most contributors in the last 30 days?", crowd(last(30)), { tolerance: 0.03 }],
    ["Top 10 repos by number of contributors in the last 7 days", crowd(last(7)), { limit: 10, tolerance: 0.03 }],
    ["Which projects had the most people contributing in the past week?", crowd(last(7)), { tolerance: 0.03 }],
  ]);
  add("top-people", "rank", [
    ["Which developers opened the most pull requests in the last 30 days?", topPeople(IS.prs, last(30))],
    ["Who opened the most PRs in the last 7 days? Leave out bots.", topPeople(IS.prs, last(7))],
    ["Top 10 people by pull requests opened in January 2026", topPeople(IS.prs, jan26), { limit: 10 }],
    ["Who reviewed the most pull requests in the last 30 days?", topPeople(IS.reviews, last(30))],
    ["Top 5 reviewers of the past week", topPeople(IS.reviews, last(7)), { limit: 5 }],
    ["Which people opened the most issues in the last 7 days?", topPeople(IS.issues, last(7))],
    ["Who wrote the most issue comments in the last 30 days?", topPeople(IS.comments, last(30))],
    ["Top 20 developers by issues opened in the last 90 days", topPeople(IS.issues, last(90)), { limit: 20 }],
  ]);
  add("repo-people", "rank", [
    [
      "Who opened the most pull requests in facebook/react in the last year?",
      topPeople(IS.prs, inRepo("facebook/react"), last(365)),
    ],
    [
      "Top 5 people by PRs opened in microsoft/vscode in the last 90 days",
      topPeople(IS.prs, inRepo("microsoft/vscode"), last(90)),
      { limit: 5 },
    ],
    [
      "Who reviews the most pull requests in kubernetes/kubernetes? Last 365 days.",
      topPeople(IS.reviews, inRepo("kubernetes/kubernetes"), last(365)),
    ],
    [
      "Top reviewers in rust-lang/rust over the last 90 days",
      topPeople(IS.reviews, inRepo("rust-lang/rust"), last(90)),
    ],
    [
      "Which developers opened the most issues in vercel/next.js in 2025?",
      topPeople(IS.issues, inRepo("vercel/next.js"), y2025),
    ],
    [
      "Who comments the most on issues in home-assistant/core, last 30 days?",
      topPeople(IS.comments, inRepo("home-assistant/core"), last(30)),
    ],
    [
      "Who pushed most often to ClickHouse/ClickHouse in the last 90 days?",
      topPeople(IS.pushes, inRepo("ClickHouse/ClickHouse"), last(90)),
    ],
  ]);
  add("repo-total", "scalar", [
    ["How many stars does facebook/react have?", count(IS.stars, inRepo("facebook/react"), all)],
    ["Total number of stars for vuejs/core", count(IS.stars, inRepo("vuejs/core"), all)],
    ["how many times has torvalds/linux been forked", count(IS.forks, inRepo("torvalds/linux"), all)],
    ["Number of forks of tensorflow/tensorflow", count(IS.forks, inRepo("tensorflow/tensorflow"), all)],
    ["How many pull requests were ever opened in rust-lang/rust?", count(IS.prs, inRepo("rust-lang/rust"), all)],
    [
      "How many issues have been opened in microsoft/vscode in total?",
      count(IS.issues, inRepo("microsoft/vscode"), all),
    ],
    ["count of releases published by vercel/next.js", count(IS.releases, inRepo("vercel/next.js"), all)],
    ["How many stars did sveltejs/svelte get altogether?", count(IS.stars, inRepo("sveltejs/svelte"), all)],
  ]);
  add("repo-window", "scalar", [
    [
      "How many stars did facebook/react gain in the last 30 days?",
      count(IS.stars, inRepo("facebook/react"), last(30)),
    ],
    ["New stars for ollama/ollama in the past week, how many?", count(IS.stars, inRepo("ollama/ollama"), last(7))],
    ["How many stars did vercel/next.js get in 2025?", count(IS.stars, inRepo("vercel/next.js"), y2025)],
    ["How many forks did pytorch/pytorch get in 2024?", count(IS.forks, inRepo("pytorch/pytorch"), y2024)],
    [
      "Number of pull requests opened in kubernetes/kubernetes in the last 90 days",
      count(IS.prs, inRepo("kubernetes/kubernetes"), last(90)),
    ],
    [
      "How many PRs were merged in microsoft/vscode in the last 30 days?",
      count(IS.merged, inRepo("microsoft/vscode"), last(30)),
    ],
    [
      "How many pull requests did rust-lang/rust merge in January 2026?",
      count(IS.merged, inRepo("rust-lang/rust"), jan26),
    ],
    [
      "How many issues were opened in vercel/next.js in the last 7 days?",
      count(IS.issues, inRepo("vercel/next.js"), last(7)),
    ],
    [
      "How many issues did home-assistant/core close in the last 30 days?",
      count(IS.closedIssues, inRepo("home-assistant/core"), last(30)),
    ],
    ["How many releases did ollama/ollama publish in 2025?", count(IS.releases, inRepo("ollama/ollama"), y2025)],
    [
      "How many reviews were there in facebook/react over the past 90 days?",
      count(IS.reviews, inRepo("facebook/react"), last(90)),
    ],
    [
      "How many merged pull requests did facebook/react have in 2024?",
      count(IS.merged, inRepo("facebook/react"), y2024),
    ],
  ]);
  add("repo-crowd", "scalar", [
    [
      "How many people contributed to facebook/react in the last year?",
      people(inRepo("facebook/react"), last(365)),
      { tolerance: 0.03 },
    ],
    [
      "Number of contributors to rust-lang/rust in the last 30 days",
      people(inRepo("rust-lang/rust"), last(30)),
      { tolerance: 0.03 },
    ],
    [
      "How many contributors did microsoft/vscode have in 2025?",
      people(inRepo("microsoft/vscode"), y2025),
      { tolerance: 0.03 },
    ],
    [
      "How many different people contributed to vuejs/core in the last 90 days?",
      people(inRepo("vuejs/core"), last(90)),
      { tolerance: 0.03 },
    ],
  ]);
  add("repo-series", "set", [
    ["Stars per month for facebook/react", by(month, IS.stars, inRepo("facebook/react"), all)],
    ["Show the monthly star history of vuejs/core", by(month, IS.stars, inRepo("vuejs/core"), all)],
    ["Daily stars of openclaw/openclaw in the last 30 days", by(day, IS.stars, inRepo("openclaw/openclaw"), last(30))],
    ["Pull requests opened per month in rust-lang/rust in 2025", by(month, IS.prs, inRepo("rust-lang/rust"), y2025)],
    [
      "Merged pull requests by month in facebook/react during 2024",
      by(month, IS.merged, inRepo("facebook/react"), y2024),
    ],
    [
      "Issues opened per month in microsoft/vscode during 2025",
      by(month, IS.issues, inRepo("microsoft/vscode"), y2025),
    ],
    ["Forks per month of tensorflow/tensorflow in 2024", by(month, IS.forks, inRepo("tensorflow/tensorflow"), y2024)],
    ["Releases per month of vercel/next.js in 2025", by(month, IS.releases, inRepo("vercel/next.js"), y2025)],
    [
      "How many stars did ollama/ollama get each day over the last 7 days?",
      by(day, IS.stars, inRepo("ollama/ollama"), last(7)),
    ],
    ["Stars per year for torvalds/linux", by("toYear(created_at)", IS.stars, inRepo("torvalds/linux"), all)],
    [
      "Weekly pull requests opened in kubernetes/kubernetes over the last 84 days",
      by("toMonday(created_at)", IS.prs, inRepo("kubernetes/kubernetes"), last(84)),
      { accept: [by("toStartOfWeek(created_at)", IS.prs, inRepo("kubernetes/kubernetes"), last(84))] },
    ],
    [
      "Issues closed per month in home-assistant/core in 2025",
      by(month, IS.closedIssues, inRepo("home-assistant/core"), y2025),
    ],
  ]);
  add("global-series", "set", [
    ["Daily stars across GitHub over the last 90 days", by(day, IS.stars, last(90))],
    ["Stars per day on all of GitHub in the last 7 days", by(day, IS.stars, last(7))],
    ["How many pull requests were opened per day on GitHub in the last 30 days?", by(day, IS.prs, last(30))],
    ["New issues per day across GitHub, last 14 days", by(day, IS.issues, last(14))],
    ["Forks per month across GitHub in 2025", by(month, IS.forks, y2025)],
    ["Pull requests merged per day across GitHub in January 2026", by(day, IS.merged, jan26)],
    ["Releases per day across GitHub in the last 30 days", by(day, IS.releases, last(30))],
    ["Total events per day on GitHub over the last 14 days", by(day, last(14))],
  ]);
  add("global-total", "scalar", [
    ["How many stars were given on GitHub in the last 24 hours?", count(IS.stars, last(1))],
    ["How many pull requests were opened across GitHub in the last 7 days?", count(IS.prs, last(7))],
    ["Total number of issues opened on GitHub in January 2026", count(IS.issues, jan26)],
    ["How many pull requests were merged on GitHub in the last 30 days?", count(IS.merged, last(30))],
    ["How many forks happened on GitHub last week?", count(IS.forks, last(7))],
    ["How many releases were published on GitHub in January 2026?", count(IS.releases, jan26)],
    ["How many events were recorded in the last 24 hours?", count(last(1))],
  ]);
  add("breakdown", "set", [
    ["What happened on GitHub in the last 24 hours, by event type?", by(type, last(1))],
    ["Breakdown of event types in the last 7 days", by(type, last(7))],
    ["Number of events by type for facebook/react in the last 30 days", by(type, inRepo("facebook/react"), last(30))],
    ["Mix of activity by event type in microsoft/vscode, last 90 days", by(type, inRepo("microsoft/vscode"), last(90))],
    ["Pull requests opened by hour of day in the last 30 days", by("toHour(created_at)", IS.prs, last(30))],
    ["Stars by hour of the day over the past week", by("toHour(created_at)", IS.stars, last(7))],
    ["Pushes per weekday in the last 28 days", by("toDayOfWeek(created_at)", IS.pushes, last(28))],
    [
      "On which weekdays are issues opened in facebook/react? Last 365 days.",
      by("toDayOfWeek(created_at)", IS.issues, inRepo("facebook/react"), last(365)),
    ],
  ]);
  const frameworks = ["facebook/react", "vuejs/core"];
  add("compare", "set", [
    ["Compare the stars of facebook/react and vuejs/core", among(frameworks, IS.stars, all)],
    ["facebook/react vs vuejs/core: new stars in the last 30 days", among(frameworks, IS.stars, last(30))],
    [
      "Compare forks of pytorch/pytorch and tensorflow/tensorflow",
      among(["pytorch/pytorch", "tensorflow/tensorflow"], IS.forks, all),
    ],
    [
      "Which had more pull requests opened in 2025, rust-lang/rust or golang/go?",
      among(["rust-lang/rust", "golang/go"], IS.prs, y2025),
    ],
    [
      "Compare issues opened in microsoft/vscode and zed-industries/zed over the last 90 days",
      among(["microsoft/vscode", "zed-industries/zed"], IS.issues, last(90)),
    ],
    [
      "stars in 2025 for sveltejs/svelte, vuejs/core and facebook/react",
      among(["sveltejs/svelte", ...frameworks], IS.stars, y2025),
    ],
    [
      "Compare merged pull requests in facebook/react and vercel/next.js in the last 30 days",
      among(["facebook/react", "vercel/next.js"], IS.merged, last(30)),
    ],
  ]);
  add("owner", "rank", [
    [
      "Which repositories of the microsoft organization gained the most stars in the last 30 days?",
      topRepos(IS.stars, owned("microsoft"), last(30)),
    ],
    [
      "Top 5 repositories owned by google by stars in the last 90 days",
      topRepos(IS.stars, owned("google"), last(90)),
      { limit: 5 },
    ],
    ["Most forked repos of the facebook organization in 2025", topRepos(IS.forks, owned("facebook"), y2025)],
    [
      "Which repositories owned by vercel had the most pull requests opened in the last 30 days?",
      topRepos(IS.prs, owned("vercel"), last(30)),
    ],
  ]);
  add("developer", "rank", [
    [
      "Which repositories did @torvalds push to most in the last 365 days?",
      topRepos(IS.pushes, actor("torvalds"), last(365)),
    ],
    ["Where did user sebmarkbage open the most pull requests in 2025?", topRepos(IS.prs, actor("sebmarkbage"), y2025)],
    [
      "In which repositories does @bpasero review the most pull requests? Last 365 days.",
      topRepos(IS.reviews, actor("bpasero"), last(365)),
    ],
  ]);
  add("developer-total", "scalar", [
    ["How many pull requests did @sebmarkbage open in 2025?", count(IS.prs, actor("sebmarkbage"), y2025)],
    ["How many reviews did user bpasero write in the last 90 days?", count(IS.reviews, actor("bpasero"), last(90))],
    ["How many issues has @antirez opened?", count(IS.issues, actor("antirez"), all)],
  ]);
  add("share", "scalar", [
    [
      "What percentage of pull requests opened in the last 30 days came from accounts ending in [bot]?",
      `SELECT 100 * countIf(actor_login LIKE '%[bot]') / count() AS value ${from(`${IS.prs} AND ${last(30)}`)}`,
      { percent: true },
    ],
    [
      "What share of the stars in the last 7 days went to openclaw/openclaw?",
      `SELECT 100 * countIf(repo_name = 'openclaw/openclaw') / count() AS value ${from(`${IS.stars} AND ${last(7)}`)}`,
      { percent: true, tolerance: 0.02 },
    ],
    [
      "How many stars per pull request opened did facebook/react get in 2025?",
      `SELECT countIf(${IS.stars}) / countIf(${IS.prs}) AS value ${from(`${inRepo("facebook/react")} AND ${y2025}`)}`,
      { tolerance: 0.01 },
    ],
  ]);
  add("busiest", "rank", [
    [
      "On which day in the last 90 days did openclaw/openclaw get the most stars?",
      `${by(day, IS.stars, inRepo("openclaw/openclaw"), last(90))} ORDER BY value DESC`,
      { limit: 1 },
    ],
    [
      "Which month had the most stars for facebook/react?",
      `${by(month, IS.stars, inRepo("facebook/react"), all)} ORDER BY value DESC`,
      { limit: 1 },
    ],
    [
      "What was the busiest day for new pull requests on GitHub in January 2026?",
      `${by(day, IS.prs, jan26)} ORDER BY value DESC`,
      { limit: 1 },
    ],
  ]);
  // The table has no such column. The right answer says so in words; `says` must appear in its explanation or notice.
  const none = (question, says) => [question, null, { says }];
  add("not-in-data", "decline", [
    none("Which programming language is most popular?", "language"),
    none("Top Python repositories by stars this month", "language|python"),
    none("Which countries have the most developers?", "country|countries|location"),
    none("How many developers from Germany opened pull requests?", "country|location|germany"),
    none("Which companies contribute most to kubernetes/kubernetes?", "compan|employer"),
    none("How many downloads does facebook/react have?", "download"),
    none("What license does vuejs/core use?", "licen[sc]e"),
    none("What is the test coverage of rust-lang/rust?", "coverage"),
    none("Will it rain tomorrow?", "weather|rain|github"),
  ]);
  return list;
}
