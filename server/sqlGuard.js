// Validates free-form SQL from the playground and the AI before it reaches ClickHouse.
// The guard is a first line of defence; the real protection is the read-only ClickHouse user/settings.

const MAX_ROWS = 1000;
const BLOCKED_FUNCTIONS =
  /\b(url|urlCluster|s3|s3Cluster|gcs|azureBlobStorage|hdfs|file|remote|remoteSecure|cluster|clusterAllReplicas|mysql|postgresql|mongodb|redis|jdbc|odbc|sqlite|executable|input|dictionary)\s*\(/i;

export class SqlGuardError extends Error {}

/** Returns a safe, single, row-limited SELECT statement or throws SqlGuardError. */
export function guardSql(input) {
  if (typeof input !== "string" || !input.trim()) throw new SqlGuardError("The query is empty.");
  if (input.length > 20000) throw new SqlGuardError("The query is too long (20,000 character limit).");

  // Remove comments so they can't hide keywords, then trailing semicolons.
  const sql = input
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .trim()
    .replace(/;+\s*$/, "")
    .trim();

  const unquoted = sql.replace(/'(?:[^'\\]|\\.)*'/g, "''"); // ignore keywords inside string literals
  if (unquoted.includes(";")) throw new SqlGuardError("Only one statement can run at a time.");
  if (!/^(SELECT|WITH)\b/i.test(unquoted))
    throw new SqlGuardError("Only SELECT queries can run here (start with SELECT or WITH).");
  if (/\bINTO\s+OUTFILE\b/i.test(unquoted)) throw new SqlGuardError("INTO OUTFILE is not allowed.");
  if (/\bFORMAT\s+\w+\s*$/i.test(unquoted))
    throw new SqlGuardError("Remove the FORMAT clause. OSphere picks the output format.");
  if (/\bSETTINGS\b/i.test(unquoted)) throw new SqlGuardError("SETTINGS clauses are not allowed.");
  if (BLOCKED_FUNCTIONS.test(unquoted))
    throw new SqlGuardError("External table functions (url, s3, file, remote, ...) are not allowed.");
  if (/\bsystem\s*\./i.test(unquoted)) throw new SqlGuardError("System tables are not available here.");

  // Always cap the rows sent back to the browser.
  return `SELECT * FROM (\n${sql}\n) LIMIT ${MAX_ROWS}`;
}
