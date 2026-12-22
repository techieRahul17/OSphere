// The github_events columns people use most, for the reference list on the SQL page.
export const COLUMNS = Object.freeze([
  ["event_type", "Enum", "WatchEvent, PullRequestEvent, PushEvent and others"],
  ["created_at", "DateTime", "When the event happened, in UTC"],
  ["repo_name", "String", "owner/name"],
  ["actor_login", "String", "Account that caused the event"],
  ["action", "Enum", "opened, closed, merged, created and others"],
  ["number", "UInt32", "Issue or pull request number"],
  ["merged_at", "DateTime", "Set on merged pull requests until October 2025"],
  ["title", "String", "Pull request titles are empty from October 2025"],
  ["labels", "Array", "Labels on the issue or pull request"],
  ["comments", "UInt32", "Comment count at the time of the event"],
  ["author_association", "Enum", "OWNER, MEMBER, CONTRIBUTOR and others"],
  ["additions", "UInt32", "Added lines, empty from October 2025"],
  ["deletions", "UInt32", "Removed lines, empty from October 2025"],
  ["push_size", "UInt32", "Commits in a push, empty from October 2025"],
  ["release_tag_name", "String", "Tag of a published release"],
  ["review_state", "Enum", "approved, changes_requested, commented"],
]);
