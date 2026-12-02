/**
 * The SQL adapter: the one thing the library needs from a Postgres driver.
 *
 * `query` runs ONE statement with `$1, $2, ...` placeholders and returns the rows as plain objects
 * keyed by column name. Every store operation is a single statement (a conditional UPDATE for a
 * claim), which Postgres runs atomically on its own, so a connection pool, postgres.js and Neon's
 * HTTP driver all fit. JSON values are sent as text and cast in SQL.
 */
export interface SqlAdapter {
  query<T = Record<string, unknown>>(sql: string, params: unknown[]): Promise<T[]>
}
