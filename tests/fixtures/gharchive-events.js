// GH Archive events in the shapes the archive uses, before and after the October 2025 payload change.
// Accounts and repositories are fictional.

const actor = (login) => ({ id: 1, login, display_login: login, url: `https://api.github.com/users/${login}` });
const repo = (name) => ({ id: 2, name, url: `https://api.github.com/repos/${name}` });

export const watch = {
  id: "1",
  type: "WatchEvent",
  actor: actor("ana-dev"),
  repo: repo("example/app"),
  payload: { action: "started" },
  public: true,
  created_at: "2026-02-10T15:04:05Z",
};

/** Full pull request payload, as recorded until October 2025. */
export const prMergedLegacy = {
  id: "2",
  type: "PullRequestEvent",
  actor: actor("ben-maintainer"),
  repo: repo("example/app"),
  payload: {
    action: "closed",
    number: 42,
    pull_request: {
      number: 42,
      title: "Fix cache invalidation",
      state: "closed",
      labels: [{ name: "bug" }, { name: "cache" }],
      comments: 3,
      review_comments: 5,
      commits: 2,
      additions: 120,
      deletions: 40,
      changed_files: 6,
      author_association: "MEMBER",
      created_at: "2025-06-01T10:00:00Z",
      updated_at: "2025-06-02T09:00:00Z",
      closed_at: "2025-06-02T09:00:00Z",
      merged_at: "2025-06-02T09:00:00Z",
      merged: true,
      merged_by: { login: "ben-maintainer" },
    },
  },
  public: true,
  created_at: "2025-06-02T09:00:01Z",
};

/** Trimmed pull request payload, as recorded from October 2025: only identifiers. */
export const prMergedTrimmed = {
  id: "3",
  type: "PullRequestEvent",
  actor: actor("ben-maintainer"),
  repo: repo("example/app"),
  payload: {
    action: "merged",
    number: 43,
    pull_request: { url: "https://api.github.com/repos/example/app/pulls/43", id: 9, number: 43, head: {}, base: {} },
  },
  public: true,
  created_at: "2026-02-10T15:10:00Z",
};

export const issueOpened = {
  id: "4",
  type: "IssuesEvent",
  actor: actor("cy-user"),
  repo: repo("example/app"),
  payload: {
    action: "opened",
    issue: {
      number: 7,
      title: "Crash on start",
      labels: [{ name: "bug" }],
      state: "open",
      comments: 0,
      author_association: "FIRST_TIME_CONTRIBUTOR",
      created_at: "2026-02-10T15:20:00Z",
      updated_at: "2026-02-10T15:20:00Z",
      closed_at: null,
    },
  },
  public: true,
  created_at: "2026-02-10T15:20:00Z",
};

export const review = {
  id: "5",
  type: "PullRequestReviewEvent",
  actor: actor("dee-reviewer"),
  repo: repo("example/app"),
  payload: {
    action: "created",
    review: { id: 11, state: "APPROVED", author_association: "COLLABORATOR" },
    pull_request: { url: "x", id: 9, number: 43, head: {}, base: {} },
  },
  public: true,
  created_at: "2026-02-10T15:30:00Z",
};

export const pushTrimmed = {
  id: "6",
  type: "PushEvent",
  actor: actor("ana-dev"),
  repo: repo("example/app"),
  payload: { repository_id: 2, push_id: 3, ref: "refs/heads/main", head: "abc", before: "def" },
  public: true,
  created_at: "2026-02-10T15:40:00Z",
};

export const pushLegacy = { ...pushTrimmed, id: "7", payload: { ...pushTrimmed.payload, size: 3, distinct_size: 2 } };

export const release = {
  id: "8",
  type: "ReleaseEvent",
  actor: actor("ben-maintainer"),
  repo: repo("example/app"),
  payload: { action: "published", release: { tag_name: "v2.1.0", name: "2.1.0" } },
  public: true,
  created_at: "2026-02-10T15:50:00Z",
};

export const ALL = [watch, prMergedTrimmed, issueOpened, review, pushTrimmed, release];
