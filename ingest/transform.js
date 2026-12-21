// Maps one GH Archive event to a row of github_events (clickhouse/schema.sql).
// Works with both payload generations: the full objects before October 2025 and the trimmed ones after
// (see docs/data-notes.md). Missing values become the column defaults, never null.

export const EVENT_TYPES = new Set([
  "CommitCommentEvent",
  "CreateEvent",
  "DeleteEvent",
  "ForkEvent",
  "GollumEvent",
  "IssueCommentEvent",
  "IssuesEvent",
  "MemberEvent",
  "PublicEvent",
  "PullRequestEvent",
  "PullRequestReviewCommentEvent",
  "PushEvent",
  "ReleaseEvent",
  "SponsorshipEvent",
  "WatchEvent",
  "GistEvent",
  "FollowEvent",
  "DownloadEvent",
  "PullRequestReviewEvent",
  "ForkApplyEvent",
  "Event",
  "TeamAddEvent",
  "DiscussionEvent",
]);

const ACTIONS = new Set([
  "created",
  "added",
  "edited",
  "deleted",
  "opened",
  "closed",
  "reopened",
  "assigned",
  "unassigned",
  "labeled",
  "unlabeled",
  "review_requested",
  "review_request_removed",
  "synchronize",
  "started",
  "published",
  "update",
  "create",
  "fork",
  "merged",
  "forked",
  "updated",
  "dismissed",
]);
const ASSOCIATIONS = new Set(["NONE", "CONTRIBUTOR", "OWNER", "COLLABORATOR", "MEMBER", "MANNEQUIN"]);
const REVIEW_STATES = new Set(["approved", "changes_requested", "commented", "dismissed", "pending"]);
const UINT32_MAX = 4_294_967_295;
const EPOCH = "1970-01-01 00:00:00";

/** "2026-02-10T15:04:05Z" to "2026-02-10 15:04:05"; anything else to the epoch, ClickHouse's empty DateTime. */
export function toDateTime(value) {
  const m = typeof value === "string" && /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/.exec(value);
  return m ? `${m[1]} ${m[2]}` : EPOCH;
}

const u32 = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.trunc(n), UINT32_MAX) : 0;
};
const str = (v) => (typeof v === "string" ? v : "");

/**
 * @param {object} event  one parsed line of a GH Archive file
 * @param {string} fileTime  the archive hour, "YYYY-MM-DD HH:00:00"
 * @returns {object | null}  a github_events row, or null for events that cannot be stored
 */
export function toRow(event, fileTime) {
  if (!event || typeof event !== "object" || !EVENT_TYPES.has(event.type)) return null;
  const actor = str(event.actor?.login);
  const repo = str(event.repo?.name);
  const createdAt = toDateTime(event.created_at);
  // GH Archive has a few events with an empty actor or repository; keep them, as the reference dataset does.
  if (createdAt === EPOCH) return null;

  const p = event.payload && typeof event.payload === "object" ? event.payload : {};
  const item = p.pull_request || p.issue || {};
  const detail = p.comment || p.review || item;
  const action = ACTIONS.has(p.action) ? p.action : "none";
  const association = str(detail.author_association).toUpperCase();
  const reviewState = str(p.review?.state).toLowerCase();

  return {
    file_time: fileTime,
    event_type: event.type,
    actor_login: actor,
    repo_name: repo,
    created_at: createdAt,
    updated_at: item.updated_at ? toDateTime(item.updated_at) : createdAt,
    action,
    number: u32(p.number ?? item.number),
    title: str(item.title),
    labels: Array.isArray(item.labels) ? item.labels.map((l) => str(l?.name)).filter(Boolean) : [],
    state: item.state === "open" || item.state === "closed" ? item.state : "none",
    comments: u32(item.comments),
    author_association: ASSOCIATIONS.has(association) ? association : "NONE",
    closed_at: toDateTime(item.closed_at),
    merged_at: toDateTime(item.merged_at),
    merged: item.merged === true || action === "merged" ? 1 : 0,
    merged_by: str(item.merged_by?.login),
    review_comments: u32(item.review_comments),
    commits: u32(item.commits),
    additions: u32(item.additions),
    deletions: u32(item.deletions),
    changed_files: u32(item.changed_files),
    push_size: u32(p.size),
    push_distinct_size: u32(p.distinct_size),
    release_tag_name: str(p.release?.tag_name),
    review_state: REVIEW_STATES.has(reviewState) ? reviewState : "none",
  };
}
