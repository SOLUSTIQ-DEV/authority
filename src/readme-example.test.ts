/** The README snippet, compiled and run. Keep it in step with README.md. */
import { describe, expect, it } from "vitest"

import { createAuthority, directoryRecipientRule, memoryStore, STARTER_INTENTS } from "@solustiq/authority"

describe("readme example", () => {
  it("runs as written", async () => {
    const sent: string[] = []
    const sendEmail = async (to: string) => {
      sent.push(to)
    }

    // readme-example:start
    const authority = createAuthority({
      store: memoryStore(), // or sqlStore({ db: pgAdapter(pool) })
      tools: [
        { name: "read_report", level: "A" },
        { name: "update_price", level: "A", confirmLevel: "B" }, // preview is A, confirm:true is B
        { name: "create_payment_link", level: "B" },
      ],
      rules: [directoryRecipientRule({ tool: "send_email", directory: () => ["alice@acme.example"] })],
      intents: STARTER_INTENTS,
    })

    const ctx = { agentId: "betty", channel: "chat", byEmail: "alice@acme.example", request: "send the deposit link to the agency" }

    // In the tool-use loop, before running what the model asked for:
    const gate = await authority.check({ tool: "create_payment_link", args: { amount: 120 }, ctx })
    if (!gate.allow) {
      // Hand gate.message back to the model; it tells the person the call is waiting (B) or refused (C).
    }

    // Later, from the approvals page, a person approves and the original call runs once:
    const parked = await authority.actions.list({ status: "needs_approval" })
    const outcome = await authority.actions.approve(parked[0]!.id, "alice@acme.example", async (action) => sendEmail(String(action.args.to ?? "agency@example")))
    // readme-example:end

    expect(gate).toMatchObject({ allow: false, level: "B" })
    expect(outcome.ok).toBe(true)
    expect(sent).toEqual(["agency@example"])
  })
})
