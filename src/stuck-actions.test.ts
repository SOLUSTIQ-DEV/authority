import { describe, expect, it } from "vitest"

import { createAuthority, memoryStore, type ToolDefinition } from "@solustiq/authority"

const TOOLS: ToolDefinition[] = [{ name: "create_payment_link", level: "B" }]
const MINUTE = 60 * 1000
const ctx = { agentId: "betty", channel: "chat", byEmail: "alice@acme.example", request: "" }

describe("actions left running by a process that died", () => {
  it("lists the ones running for more than 10 minutes and does not run them again", async () => {
    const store = memoryStore()
    let t = Date.parse("2026-12-02T10:00:00Z")
    const clock = () => new Date(t)
    const before = createAuthority({ store, tenant: "acme", tools: TOOLS, clock })

    const park = async (amount: number) => {
      const parked = await before.check({ tool: "create_payment_link", args: { amount }, ctx })
      if (parked.allow || parked.level !== "B") throw new Error("unreachable")
      return parked.actionId!
    }
    const runs: string[] = []
    // The run starts and never settles: the process died before the result was stored.
    const approveAndDie = (id: string) =>
      new Promise<void>((started) => {
        void before.actions.approve(id, "alice@acme.example", (action) => {
          runs.push(action.id)
          started()
          return new Promise<never>(() => {})
        })
      })

    // Both are parked at the same time; what counts is how long each has been running.
    const stuck = await park(1)
    const recent = await park(2)
    await approveAndDie(stuck)
    t += 9 * MINUTE
    await approveAndDie(recent)
    t += 2 * MINUTE

    const after = createAuthority({ store, tenant: "acme", tools: TOOLS, clock })
    const listed = await after.actions.list({ status: "running", updatedBefore: new Date(t - 10 * MINUTE) })
    expect(
      listed.map((a) => a.id),
      "only the action running for more than 10 minutes is listed",
    ).toEqual([stuck])

    expect(listed[0]).toMatchObject({ status: "running", decidedBy: "alice@acme.example", args: { amount: 1 } })
    expect(runs).toEqual([stuck, recent])
    expect(await after.actions.get(stuck)).toMatchObject({ status: "running", result: null })
  })
})
