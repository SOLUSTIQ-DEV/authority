/**
 * The Postgres store, over any `SqlAdapter` (pg, postgres.js, Neon). One statement per operation;
 * identifiers are constants, every value is a bound parameter, JSON travels as text.
 */
import type { ActionRecord, ActionStatus, DecisionRecord } from "../core/types.js"
import { StoreError } from "../core/errors.js"
import type { SqlAdapter } from "./sql.js"
import { MIGRATION_STATEMENTS } from "./schema.js"
import type { ActionFilter, AuthorityStore } from "./types.js"

export interface SqlStoreOptions {
  db: SqlAdapter
}

export interface SqlStore extends AuthorityStore {
  /** Run the idempotent schema statements. */
  migrate(): Promise<void>
}

type ActionRow = {
  id: string
  tenant: string
  agent_id: string
  tool: string
  args_hash: string
  args: unknown
  title: string
  reason: string
  channel: string
  by_email: string | null
  request: string | null
  status: ActionStatus
  decided_by: string | null
  decided_at: string | Date | null
  result: unknown
  created_at: string | Date
  updated_at: string | Date
}

type DecisionRow = {
  id: string
  tenant: string
  agent_id: string
  level: "A" | "B" | "C"
  tool: string
  args_hash: string
  args: unknown
  channel: string
  by_email: string | null
  outcome: DecisionRecord["outcome"]
  action_id: string | null
  approved_by: string | null
  note: string | null
  created_at: string | Date
}

const date = (v: string | Date): Date => (v instanceof Date ? v : new Date(v))
const dateOrNull = (v: string | Date | null): Date | null => (v === null ? null : date(v))
const json = (v: unknown): unknown => (typeof v === "string" ? JSON.parse(v) : v)

const ACTION_COLS = "id, tenant, agent_id, tool, args_hash, args, title, reason, channel, by_email, request, status, decided_by, decided_at, result, created_at, updated_at"
const DECISION_COLS = "id, tenant, agent_id, level, tool, args_hash, args, channel, by_email, outcome, action_id, approved_by, note, created_at"

function toAction(r: ActionRow): ActionRecord {
  return {
    id: r.id,
    tenant: r.tenant,
    agentId: r.agent_id,
    tool: r.tool,
    argsHash: r.args_hash,
    args: (json(r.args) as ActionRecord["args"]) ?? {},
    title: r.title,
    reason: r.reason,
    channel: r.channel,
    byEmail: r.by_email,
    request: r.request,
    status: r.status,
    decidedBy: r.decided_by,
    decidedAt: dateOrNull(r.decided_at),
    result: json(r.result) ?? null,
    createdAt: date(r.created_at),
    updatedAt: date(r.updated_at),
  }
}

function toDecision(r: DecisionRow): DecisionRecord {
  return {
    id: r.id,
    tenant: r.tenant,
    agentId: r.agent_id,
    level: r.level,
    tool: r.tool,
    argsHash: r.args_hash,
    args: (json(r.args) as DecisionRecord["args"]) ?? null,
    channel: r.channel,
    byEmail: r.by_email,
    outcome: r.outcome,
    actionId: r.action_id,
    approvedBy: r.approved_by,
    note: r.note,
    createdAt: date(r.created_at),
  }
}

export function sqlStore(options: SqlStoreOptions): SqlStore {
  const db = options.db
  if (!db || typeof db.query !== "function") throw new TypeError("sqlStore: pass a SqlAdapter as db")

  async function q<T>(sql: string, params: unknown[]): Promise<T[]> {
    try {
      return await db.query<T>(sql, params)
    } catch (e) {
      throw new StoreError(`authority store: ${e instanceof Error ? e.message : String(e)}`, e)
    }
  }

  return {
    async migrate() {
      for (const s of MIGRATION_STATEMENTS) await q(s, [])
    },

    async insertDecision(d) {
      const rows = await q<DecisionRow>(
        `INSERT INTO authority_decisions (${DECISION_COLS}) VALUES ($1, $2, $3, $4, $5, $6, $7::text::jsonb, $8, $9, $10, $11, $12, $13, $14) RETURNING ${DECISION_COLS}`,
        [d.id, d.tenant, d.agentId, d.level, d.tool, d.argsHash, d.args === null ? null : JSON.stringify(d.args), d.channel, d.byEmail, d.outcome, d.actionId, d.approvedBy, d.note, d.now.toISOString()],
      )
      return toDecision(rows[0]!)
    },
    async recentDecisions(tenant, limit) {
      const rows = await q<DecisionRow>(`SELECT ${DECISION_COLS} FROM authority_decisions WHERE tenant = $1 ORDER BY created_at DESC, id DESC LIMIT $2`, [tenant, limit])
      return rows.map(toDecision)
    },

    async findPendingAction(tenant, agentId, tool, argsHash) {
      const rows = await q<ActionRow>(
        `SELECT ${ACTION_COLS} FROM authority_actions WHERE tenant = $1 AND agent_id = $2 AND tool = $3 AND args_hash = $4 AND status = 'needs_approval' ORDER BY created_at ASC LIMIT 1`,
        [tenant, agentId, tool, argsHash],
      )
      return rows[0] ? toAction(rows[0]) : null
    },
    async insertAction(a) {
      const rows = await q<ActionRow>(
        `INSERT INTO authority_actions (${ACTION_COLS}) VALUES ($1, $2, $3, $4, $5, $6::text::jsonb, $7, $8, $9, $10, $11, 'needs_approval', NULL, NULL, NULL, $12, $12) RETURNING ${ACTION_COLS}`,
        [a.id, a.tenant, a.agentId, a.tool, a.argsHash, JSON.stringify(a.args), a.title, a.reason, a.channel, a.byEmail, a.request, a.now.toISOString()],
      )
      return toAction(rows[0]!)
    },
    async getAction(tenant, id) {
      const rows = await q<ActionRow>(`SELECT ${ACTION_COLS} FROM authority_actions WHERE tenant = $1 AND id = $2`, [tenant, id])
      return rows[0] ? toAction(rows[0]) : null
    },
    async claimAction(tenant, id, by, now) {
      const rows = await q<ActionRow>(
        `UPDATE authority_actions SET status = 'running', decided_by = $3, decided_at = $4, updated_at = $4 WHERE tenant = $1 AND id = $2 AND status = 'needs_approval' RETURNING ${ACTION_COLS}`,
        [tenant, id, by, now.toISOString()],
      )
      return rows[0] ? toAction(rows[0]) : null
    },
    async finishAction(tenant, id, status, result, now) {
      const rows = await q<ActionRow>(
        `UPDATE authority_actions SET status = $3, result = $4::text::jsonb, updated_at = $5 WHERE tenant = $1 AND id = $2 AND status = 'running' RETURNING ${ACTION_COLS}`,
        [tenant, id, status, result === undefined ? null : JSON.stringify(result), now.toISOString()],
      )
      return rows[0] ? toAction(rows[0]) : null
    },
    async rejectAction(tenant, id, by, note, now) {
      const rows = await q<ActionRow>(
        `UPDATE authority_actions SET status = 'rejected', decided_by = $3, decided_at = $4, updated_at = $4, result = $5::text::jsonb WHERE tenant = $1 AND id = $2 AND status = 'needs_approval' RETURNING ${ACTION_COLS}`,
        [tenant, id, by, now.toISOString(), note === null ? null : JSON.stringify({ note })],
      )
      return rows[0] ? toAction(rows[0]) : null
    },
    async listActions(tenant, filter: ActionFilter) {
      const statuses = filter.status === undefined ? null : Array.isArray(filter.status) ? filter.status : [filter.status]
      const limit = Math.min(Math.max(1, filter.limit ?? 50), 500)
      const rows = await q<ActionRow>(
        `SELECT ${ACTION_COLS} FROM authority_actions WHERE tenant = $1 AND ($2::text[] IS NULL OR status = ANY($2::text[])) AND ($3::text IS NULL OR agent_id = $3) AND ($4::timestamptz IS NULL OR updated_at < $4::timestamptz) ORDER BY created_at DESC, id DESC LIMIT $5`,
        [tenant, statuses, filter.agentId ?? null, filter.updatedBefore?.toISOString() ?? null, limit],
      )
      return rows.map(toAction)
    },
    async expireActions(tenant, before, now) {
      const rows = await q<{ id: string }>(
        `UPDATE authority_actions SET status = 'expired', updated_at = $3 WHERE tenant = $1 AND status = 'needs_approval' AND created_at < $2 RETURNING id`,
        [tenant, before.toISOString(), now.toISOString()],
      )
      return rows.length
    },
  }
}
