/**
 * The store contract: the behaviour every `AuthorityStore` must have. Run against the memory store
 * and against Postgres (when a database URL is set) so both agree.
 */
import { describe, expect, it } from "vitest"

import type { AuthorityStore, NewAction, NewDecision } from "./types.js"

let n = 0
const id = () => `id-${++n}-${Math.random().toString(36).slice(2, 8)}`

const action = (o: Partial<NewAction> = {}): NewAction => ({
  id: id(),
  tenant: "acme",
  agentId: "betty",
  tool: "create_payment_link",
  argsHash: "abc",
  args: { amount: 1 },
  title: "create_payment_link (write)",
  reason: "write",
  channel: "chat",
  byEmail: "alice@acme.example",
  request: "make a link",
  now: new Date("2026-12-02T10:00:00Z"),
  ...o,
})

const decision = (o: Partial<NewDecision> = {}): NewDecision => ({
  id: id(),
  tenant: "acme",
  agentId: "betty",
  level: "B",
  tool: "create_payment_link",
  argsHash: "abc",
  args: { amount: 1 },
  channel: "chat",
  byEmail: "alice@acme.example",
  outcome: "parked",
  actionId: null,
  approvedBy: null,
  note: "write",
  now: new Date("2026-12-02T10:00:00Z"),
  ...o,
})

export function storeContract(label: string, setup: () => Promise<AuthorityStore>): void {
  describe(`store contract: ${label}`, () => {
    it("inserts and finds a pending action by agent, tool and hash, within the tenant", async () => {
      const s = await setup()
      const a = await s.insertAction(action())
      expect(a).toMatchObject({ status: "needs_approval", args: { amount: 1 }, decidedBy: null, result: null })
      expect(a.createdAt.toISOString()).toBe("2026-12-02T10:00:00.000Z")
      expect((await s.findPendingAction("acme", "betty", "create_payment_link", "abc"))?.id).toBe(a.id)
      expect(await s.findPendingAction("acme", "betty", "create_payment_link", "other")).toBeNull()
      expect(await s.findPendingAction("other", "betty", "create_payment_link", "abc")).toBeNull()
      expect((await s.getAction("acme", a.id))?.id).toBe(a.id)
      expect(await s.getAction("other", a.id)).toBeNull()
    })

    it("claims once: needs_approval to running, then done or failed; a second claim returns null", async () => {
      const s = await setup()
      const a = await s.insertAction(action())
      const now = new Date("2026-12-02T11:00:00Z")
      const claimed = await s.claimAction("acme", a.id, "alice", now)
      expect(claimed).toMatchObject({ status: "running", decidedBy: "alice" })
      expect(claimed?.decidedAt?.toISOString()).toBe(now.toISOString())
      expect(await s.claimAction("acme", a.id, "bob", now)).toBeNull()
      expect(await s.findPendingAction("acme", "betty", "create_payment_link", "abc")).toBeNull()
      const done = await s.finishAction("acme", a.id, "done", { ok: 1 }, now)
      expect(done).toMatchObject({ status: "done", result: { ok: 1 } })
      expect(await s.finishAction("acme", a.id, "failed", { error: "x" }, now)).toBeNull()
      const b = await s.insertAction(action({ argsHash: "def" }))
      await s.claimAction("acme", b.id, "alice", now)
      expect(await s.finishAction("acme", b.id, "failed", { error: "boom" }, now)).toMatchObject({ status: "failed", result: { error: "boom" } })
    })

    it("rejects only a waiting action and keeps the note", async () => {
      const s = await setup()
      const a = await s.insertAction(action())
      const now = new Date("2026-12-02T11:00:00Z")
      expect(await s.rejectAction("acme", a.id, "alice", "not now", now)).toMatchObject({ status: "rejected", decidedBy: "alice", result: { note: "not now" } })
      expect(await s.rejectAction("acme", a.id, "alice", null, now)).toBeNull()
      const b = await s.insertAction(action({ argsHash: "ghi" }))
      expect(await s.rejectAction("acme", b.id, "alice", null, now)).toMatchObject({ status: "rejected", result: null })
    })

    it("lists newest first with status and agent filters and a limit; expires old waiting actions", async () => {
      const s = await setup()
      const t0 = new Date("2026-12-01T10:00:00Z")
      const t1 = new Date("2026-12-02T10:00:00Z")
      const old = await s.insertAction(action({ argsHash: "1", now: t0 }))
      const fresh = await s.insertAction(action({ argsHash: "2", now: t1 }))
      const other = await s.insertAction(action({ argsHash: "3", agentId: "leo", now: t1 }))
      await s.insertAction(action({ tenant: "other", argsHash: "4", now: t1 }))
      const all = await s.listActions("acme", {})
      expect(all.map((a) => a.id)).toContain(old.id)
      expect(all).toHaveLength(3)
      expect(all[0]!.createdAt.getTime()).toBeGreaterThanOrEqual(all[2]!.createdAt.getTime())
      expect((await s.listActions("acme", { agentId: "leo" })).map((a) => a.id)).toEqual([other.id])
      expect(await s.listActions("acme", { limit: 1 })).toHaveLength(1)
      expect(await s.expireActions("acme", new Date("2026-12-02T00:00:00Z"), t1)).toBe(1)
      expect((await s.getAction("acme", old.id))?.status).toBe("expired")
      expect((await s.getAction("acme", fresh.id))?.status).toBe("needs_approval")
      expect((await s.listActions("acme", { status: ["expired", "needs_approval"] })).length).toBe(3)
      expect((await s.listActions("acme", { status: "expired" })).map((a) => a.id)).toEqual([old.id])
    })

    it("stores decisions and lists them newest first within the tenant", async () => {
      const s = await setup()
      const a = await s.insertDecision(decision({ now: new Date("2026-12-02T10:00:00Z") }))
      const b = await s.insertDecision(decision({ outcome: "refused", level: "C", args: null, now: new Date("2026-12-02T10:01:00Z") }))
      await s.insertDecision(decision({ tenant: "other" }))
      expect(a).toMatchObject({ outcome: "parked", args: { amount: 1 } })
      expect(b).toMatchObject({ outcome: "refused", level: "C", args: null })
      const recent = await s.recentDecisions("acme", 10)
      expect(recent.map((d) => d.id)).toEqual([b.id, a.id])
      expect(await s.recentDecisions("acme", 1)).toHaveLength(1)
    })
  })
}
