/**
 * In-memory store for tests and single-process use. Data is lost when the process exits.
 *
 * Every method yields to the event loop once and then does its work synchronously, so each method
 * is atomic (JavaScript runs one callback at a time) while concurrent callers still interleave
 * between calls, as they would against a database.
 */
import type { ActionRecord, DecisionRecord } from "../core/types.js"
import type { ActionFilter, AuthorityStore } from "./types.js"

export interface MemoryStore extends AuthorityStore {
  reset(): void
  /** Snapshots for assertions. */
  actions(): ActionRecord[]
  decisions(): DecisionRecord[]
}

const clone = <T>(v: T): T => structuredClone(v)
const tick = () => new Promise<void>((r) => setImmediate(r))

export function memoryStore(): MemoryStore {
  let actions: ActionRecord[] = []
  let decisions: DecisionRecord[] = []
  const mine = (tenant: string) => (a: { tenant: string }) => a.tenant === tenant

  return {
    reset() {
      actions = []
      decisions = []
    },
    actions: () => clone(actions),
    decisions: () => clone(decisions),

    async insertDecision(d) {
      await tick()
      const row: DecisionRecord = {
        id: d.id,
        tenant: d.tenant,
        agentId: d.agentId,
        level: d.level,
        tool: d.tool,
        argsHash: d.argsHash,
        args: d.args === null ? null : clone(d.args),
        channel: d.channel,
        byEmail: d.byEmail,
        outcome: d.outcome,
        actionId: d.actionId,
        approvedBy: d.approvedBy,
        note: d.note,
        createdAt: new Date(d.now),
      }
      decisions.push(row)
      return clone(row)
    },
    async recentDecisions(tenant, limit) {
      await tick()
      return clone(
        decisions
          .filter(mine(tenant))
          .slice()
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, limit),
      )
    },

    async findPendingAction(tenant, agentId, tool, argsHash) {
      await tick()
      const hit = actions.find((a) => a.tenant === tenant && a.agentId === agentId && a.tool === tool && a.argsHash === argsHash && a.status === "needs_approval")
      return hit ? clone(hit) : null
    },
    async insertAction(a) {
      await tick()
      const row: ActionRecord = {
        id: a.id,
        tenant: a.tenant,
        agentId: a.agentId,
        tool: a.tool,
        argsHash: a.argsHash,
        args: clone(a.args),
        title: a.title,
        reason: a.reason,
        channel: a.channel,
        byEmail: a.byEmail,
        request: a.request,
        status: "needs_approval",
        decidedBy: null,
        decidedAt: null,
        result: null,
        createdAt: new Date(a.now),
        updatedAt: new Date(a.now),
      }
      actions.push(row)
      return clone(row)
    },
    async getAction(tenant, id) {
      await tick()
      const hit = actions.find((a) => a.tenant === tenant && a.id === id)
      return hit ? clone(hit) : null
    },
    async claimAction(tenant, id, by, now) {
      await tick()
      const hit = actions.find((a) => a.tenant === tenant && a.id === id && a.status === "needs_approval")
      if (!hit) return null
      hit.status = "running"
      hit.decidedBy = by
      hit.decidedAt = new Date(now)
      hit.updatedAt = new Date(now)
      return clone(hit)
    },
    async finishAction(tenant, id, status, result, now) {
      await tick()
      const hit = actions.find((a) => a.tenant === tenant && a.id === id && a.status === "running")
      if (!hit) return null
      hit.status = status
      hit.result = result === undefined ? null : clone(result)
      hit.updatedAt = new Date(now)
      return clone(hit)
    },
    async rejectAction(tenant, id, by, note, now) {
      await tick()
      const hit = actions.find((a) => a.tenant === tenant && a.id === id && a.status === "needs_approval")
      if (!hit) return null
      hit.status = "rejected"
      hit.decidedBy = by
      hit.decidedAt = new Date(now)
      hit.result = note === null ? null : { note }
      hit.updatedAt = new Date(now)
      return clone(hit)
    },
    async listActions(tenant, filter: ActionFilter) {
      await tick()
      const statuses = filter.status === undefined ? null : Array.isArray(filter.status) ? filter.status : [filter.status]
      const updatedBefore = filter.updatedBefore?.getTime()
      const limit = Math.min(Math.max(1, filter.limit ?? 50), 500)
      return clone(
        actions
          .filter(mine(tenant))
          .filter((a) => (statuses ? statuses.includes(a.status) : true))
          .filter((a) => (filter.agentId ? a.agentId === filter.agentId : true))
          .filter((a) => (updatedBefore === undefined ? true : a.updatedAt.getTime() < updatedBefore))
          .slice()
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, limit),
      )
    },
    async expireActions(tenant, before, now) {
      await tick()
      let n = 0
      for (const a of actions) {
        if (a.tenant === tenant && a.status === "needs_approval" && a.createdAt.getTime() < before.getTime()) {
          a.status = "expired"
          a.updatedAt = new Date(now)
          n++
        }
      }
      return n
    },
  }
}
