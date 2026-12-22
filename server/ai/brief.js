// The rule-based repository summary, used when no model is configured or a call fails. Pure functions, no I/O.

/** Month-over-month change in percent, or null when there is no baseline. */
export function growthPct(current, previous) {
  return previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
}

/** Plain-language summary of a repository's metrics, with the same four sections the model is asked for. */
export function templateBrief(m) {
  const fmt = (v) => Number(v || 0).toLocaleString("en-US");
  const trend = growthPct(m.stars_30d, m.stars_prev_30d);
  const mergeRate = m.prs_opened > 0 ? Math.round((m.prs_merged / m.prs_opened) * 100) : null;
  const closeRate = m.issues_opened > 0 ? Math.round((m.issues_closed / m.issues_opened) * 100) : null;
  const watch = [];
  if (trend !== null && trend < -25) watch.push(`star growth fell ${Math.abs(trend)}% month over month`);
  if (closeRate !== null && closeRate < 60) watch.push(`only ${closeRate}% of opened issues have been closed`);
  if (mergeRate !== null && mergeRate < 40) watch.push(`a low pull request merge rate (${mergeRate}%)`);
  if ((m.contributors_30d ?? 0) < 5) watch.push("fewer than five people contributed in the last 30 days");

  const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  return [
    `**Momentum.** ${fmt(m.stars)} stars in total, ${fmt(m.stars_30d)} in the last 30 days` +
      (trend === null ? "." : ` (${trend >= 0 ? "+" : ""}${trend}% against the previous 30 days).`),
    `**Community.** ${fmt(m.contributors)} people have contributed through pushes, pull requests, issues or reviews; ${fmt(m.contributors_30d)} of them in the last 30 days. ${fmt(m.forks)} forks.`,
    `**Delivery.** ${fmt(m.prs_opened)} pull requests opened and ${fmt(m.prs_merged)} merged` +
      (mergeRate === null ? "" : ` (${mergeRate}%)`) +
      `; ${fmt(m.issues_opened)} issues opened and ${fmt(m.issues_closed)} closed; ${fmt(m.releases)} releases.`,
    `**Watch.** ${watch.length ? sentence(watch.join("; ")) + "." : "Nothing in these numbers needs attention."}`,
  ].join("\n\n");
}
