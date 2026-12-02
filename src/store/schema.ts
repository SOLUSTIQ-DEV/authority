/**
 * The two tables. Idempotent statements (IF NOT EXISTS), safe to run on every boot through
 * `migrate`, or apply `sql/authority.sql` yourself. The decisions table is append-only: the
 * trigger refuses UPDATE and DELETE, so the record of what the gate did cannot be rewritten.
 */
export const MIGRATION_STATEMENTS: readonly string[] = Object.freeze([
  `CREATE TABLE IF NOT EXISTS authority_actions (
  id text PRIMARY KEY,
  tenant text NOT NULL DEFAULT '',
  agent_id text NOT NULL,
  tool text NOT NULL,
  args_hash text NOT NULL,
  args jsonb NOT NULL DEFAULT '{}'::jsonb,
  title text NOT NULL,
  reason text NOT NULL DEFAULT '',
  channel text NOT NULL DEFAULT '',
  by_email text,
  request text,
  status text NOT NULL CHECK (status IN ('needs_approval', 'running', 'done', 'failed', 'rejected', 'expired')),
  decided_by text,
  decided_at timestamptz,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`,
  `CREATE INDEX IF NOT EXISTS authority_actions_pending ON authority_actions (tenant, agent_id, tool, args_hash) WHERE status = 'needs_approval'`,
  `CREATE INDEX IF NOT EXISTS authority_actions_status ON authority_actions (tenant, status, created_at)`,
  `CREATE TABLE IF NOT EXISTS authority_decisions (
  id text PRIMARY KEY,
  tenant text NOT NULL DEFAULT '',
  agent_id text NOT NULL,
  level text NOT NULL CHECK (level IN ('A', 'B', 'C')),
  tool text NOT NULL,
  args_hash text NOT NULL,
  args jsonb,
  channel text NOT NULL DEFAULT '',
  by_email text,
  outcome text NOT NULL CHECK (outcome IN ('executed', 'parked', 'refused', 'failed')),
  action_id text,
  approved_by text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
)`,
  `CREATE INDEX IF NOT EXISTS authority_decisions_recent ON authority_decisions (tenant, created_at)`,
  `CREATE OR REPLACE FUNCTION authority_decisions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'authority_decisions is append-only';
END
$$`,
  `DROP TRIGGER IF EXISTS authority_decisions_no_change ON authority_decisions`,
  `CREATE TRIGGER authority_decisions_no_change BEFORE UPDATE OR DELETE ON authority_decisions FOR EACH ROW EXECUTE FUNCTION authority_decisions_append_only()`,
])

/** The same statements as one script, for psql or a migration tool. */
export const AUTHORITY_SQL: string = `-- @solustiq/authority schema. Idempotent: safe to run on every boot.\n\n${MIGRATION_STATEMENTS.map((s) => `${s};`).join("\n\n")}\n`
