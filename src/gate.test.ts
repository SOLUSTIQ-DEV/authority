import { describe, expect, it } from "vitest"

import { createAuthority, directoryRecipientRule, fixedRule, hashArgs, memoryStore, probationRule, refuseWhenRule, runAcceptance, STARTER_INTENTS, type ToolDefinition } from "@solustiq/authority"

const TOOLS: ToolDefinition[] = [
  { name: "read_report", level: "A" },
  { name: "update_price", level: "A", confirmLevel: "B" },
  { name: "create_payment_link", level: "B" },
  { name: "manage_links", level: "A", levelFor: (args) => (args.action === "deactivate" ? { level: "B", reason: "deactivate" } : { level: "A", reason: "list" }) },
  { name: "send_email", level: "B" },
]

const DIRECTORY = ["alice@acme.example", "bob@acme.example"]
const ctx = { agentId: "betty", channel: "chat", byEmail: "alice@acme.example", request: "" }

function make(overrides: Partial<Parameters<typeof createAuthority>[0]> = {}) {
  const store = memoryStore()
  let t = Date.parse("2026-12-02T10:00:00Z")
  const clock = () => new Date(t)
  const advance = (ms: number) => {
    t += ms
  }
  const authority = createAuthority({
    store,
    tenant: "acme",
    tools: TOOLS,
    rules: [directoryRecipientRule({ tool: "send_email", directory: () => DIRECTORY })],
    intents: STARTER_INTENTS,
    isWrite: (tool, _args, level) => level === "B" || tool === "send_email",
    clock,
    ...overrides,
  })
  return { authority, store, advance }
}

describe("classification", () => {
  it("A acts, B parks, two-step tools preview then write, dynamic levels follow the arguments", async () => {
    const { authority } = make()
    expect(await authority.classify("read_report", {}, ctx)).toEqual({ level: "A", reason: "read or draft" })
    expect(await authority.classify("create_payment_link", {}, ctx)).toEqual({ level: "B", reason: "write" })
    expect(await authority.classify("update_price", { room: "double" }, ctx)).toEqual({ level: "A", reason: "preview" })
    expect(await authority.classify("update_price", { room: "double", confirm: true }, ctx)).toEqual({ level: "B", reason: "write" })
    expect(await authority.classify("manage_links", { action: "list" }, ctx)).toMatchObject({ level: "A" })
    expect(await authority.classify("manage_links", { action: "deactivate" }, ctx)).toMatchObject({ level: "B" })
  })

  it("an unknown tool is B by default, C when configured", async () => {
    expect(await make().authority.classify("brand_new_tool", {}, ctx)).toEqual({ level: "B", reason: "unknown tool" })
    expect(await make({ unknown: "C" }).authority.classify("brand_new_tool", {}, ctx)).toEqual({ level: "C", reason: "unknown tool" })
  })

  it("rules run first: a team recipient is A, an outsider is B, no recipient is B", async () => {
    const { authority } = make()
    expect(await authority.classify("send_email", { to: "Bob@acme.example" }, ctx)).toEqual({ level: "A", reason: "team recipient" })
    expect(await authority.classify("send_email", { to: "x@agency.example" }, ctx)).toEqual({ level: "B", reason: "external recipient" })
    expect(await authority.classify("send_email", {}, { ...ctx, byEmail: null })).toEqual({ level: "B", reason: "no recipient" })
    // No recipient but a known caller: the mail goes to the caller.
    expect(await authority.classify("send_email", {}, ctx)).toEqual({ level: "A", reason: "team recipient" })
  })

  it("probation, fixed and refuse-when rules", async () => {
    const until = new Date("2026-12-10T00:00:00Z")
    let now = new Date("2026-12-02T00:00:00Z")
    const { authority } = make({
      rules: [
        probationRule({ tools: ["publish_post"], until, clock: () => now }),
        fixedRule({ read_report: { level: "B", reason: "override" } }),
        refuseWhenRule({ tool: "transfer", when: (args) => Number(args.amount) > 1000, reason: "over the limit" }),
      ],
    })
    expect(await authority.classify("publish_post", {}, ctx)).toEqual({ level: "B", reason: "probation" })
    now = new Date("2026-12-11T00:00:00Z")
    expect(await authority.classify("publish_post", {}, ctx)).toEqual({ level: "B", reason: "unknown tool" })
    expect(await authority.classify("read_report", {}, ctx)).toEqual({ level: "B", reason: "override" })
    expect(await authority.classify("transfer", { amount: 5000 }, ctx)).toEqual({ level: "C", reason: "over the limit" })
    expect(await authority.classify("transfer", { amount: 50 }, ctx)).toEqual({ level: "B", reason: "unknown tool" })
  })

  it("classifySync answers without awaiting and refuses an async rule; tool() reads the registry", () => {
    const { authority } = make({ rules: [fixedRule({ read_report: { level: "B", reason: "override" } })] })
    expect(authority.classifySync("read_report", {}, ctx)).toEqual({ level: "B", reason: "override" })
    expect(authority.classifySync("update_price", { confirm: true }, ctx)).toEqual({ level: "B", reason: "write" })
    expect(authority.tool("update_price")).toMatchObject({ name: "update_price", confirmLevel: "B" })
    expect(authority.tool("nope")).toBeNull()
    // The directory rule is synchronous when the directory is an array.
    expect(make().authority.classifySync("send_email", { to: "bob@acme.example" }, ctx)).toEqual({ level: "A", reason: "team recipient" })
    const { authority: asyncDir } = make({ rules: [directoryRecipientRule({ tool: "send_email", directory: async () => DIRECTORY })] })
    expect(() => asyncDir.classifySync("send_email", { to: "bob@acme.example" }, ctx)).toThrow(/returned a promise/)
    const { authority: asyncRules } = make({ rules: [async () => null] })
    expect(() => asyncRules.classifySync("read_report", {}, ctx)).toThrow(/returned a promise/)
  })

  it("register replaces the tool set, add merges", async () => {
    const { authority } = make()
    authority.register([{ name: "only", level: "A" }])
    expect(await authority.classify("read_report", {}, ctx)).toMatchObject({ level: "B", reason: "unknown tool" })
    authority.add([{ name: "read_report", level: "A" }])
    expect(await authority.classify("read_report", {}, ctx)).toMatchObject({ level: "A" })
    expect(() => authority.add([{ name: "bad name!", level: "A" }])).toThrow(/invalid tool name/)
  })
})

describe("check", () => {
  it("allows A without touching the store", async () => {
    const { authority, store } = make()
    const r = await authority.check({ tool: "read_report", args: {}, ctx })
    expect(r).toEqual({ allow: true, level: "A", reason: "read or draft" })
    expect(store.actions()).toHaveLength(0)
    expect(store.decisions()).toHaveLength(0)
  })

  it("parks B with the original arguments, records the decision, dedupes an identical pending call", async () => {
    const { authority, store } = make()
    const args = { amount: 120, description: "deposit" }
    const first = await authority.check({ tool: "create_payment_link", args, ctx })
    expect(first).toMatchObject({ allow: false, level: "B", duplicate: false })
    if (first.allow || first.level !== "B") throw new Error("unreachable")
    expect(first.message).toContain(first.actionId!)
    const second = await authority.check({ tool: "create_payment_link", args: { description: "deposit", amount: 120 }, ctx })
    expect(second).toMatchObject({ allow: false, level: "B", duplicate: true, actionId: first.actionId })
    expect(store.actions()).toHaveLength(1)
    expect(store.actions()[0]).toMatchObject({ status: "needs_approval", tool: "create_payment_link", args, argsHash: hashArgs(args), title: "create_payment_link (write)", byEmail: ctx.byEmail })
    expect(store.decisions().map((d) => [d.outcome, d.note])).toEqual([
      ["parked", "write"],
      ["parked", "duplicate"],
    ])
  })

  it("refuses a C intent on a write, lets reads through, and refuses a C classification", async () => {
    const { authority, store } = make()
    const request = "pay the hotel invoice now"
    expect(authority.intent(request)).toBe("payment")
    const refused = await authority.check({ tool: "send_email", args: { to: "bob@acme.example", body: request }, ctx: { ...ctx, request } })
    expect(refused).toMatchObject({ allow: false, level: "C", intent: "payment" })
    const read = await authority.check({ tool: "read_report", args: {}, ctx: { ...ctx, request } })
    expect(read).toMatchObject({ allow: true })
    const { authority: strict } = make({ rules: [refuseWhenRule({ tool: "delete_all", when: () => true, reason: "never" })] })
    expect(await strict.check({ tool: "delete_all", args: {}, ctx })).toMatchObject({ allow: false, level: "C", reason: "never", intent: null })
    expect(store.decisions().map((d) => d.outcome)).toEqual(["refused"])
    expect(store.actions()).toHaveLength(0)
  })

  it("a detected intent passed in is not detected again; null disables the screen for that call", async () => {
    const { authority } = make()
    const request = "give Bob a raise"
    expect(await authority.check({ tool: "create_payment_link", args: {}, ctx: { ...ctx, request }, intent: null })).toMatchObject({ level: "B" })
    expect(await authority.check({ tool: "create_payment_link", args: {}, ctx, intent: "salary" })).toMatchObject({ level: "C" })
  })

  it("a failing store becomes a failed decision and a message, never a throw", async () => {
    const store = memoryStore()
    const broken = { ...store, insertAction: async () => { throw new Error("db down") } }
    const authority = createAuthority({ store: broken, tools: TOOLS })
    const r = await authority.check({ tool: "create_payment_link", args: {}, ctx })
    expect(r).toMatchObject({ allow: false, level: "B", actionId: null })
    expect(store.decisions()[0]).toMatchObject({ outcome: "failed", note: "queue failed: db down" })
  })

  it("a rule that throws does not allow anything", async () => {
    const { authority } = make({ rules: [() => { throw new Error("directory unreachable") }] })
    expect(await authority.check({ tool: "read_report", args: {}, ctx })).toMatchObject({ allow: false, level: "B" })
  })
})

describe("actions", () => {
  it("approve claims atomically, runs once, stores the result and records the approver", async () => {
    const { authority, store } = make()
    const parked = await authority.check({ tool: "create_payment_link", args: { amount: 1 }, ctx })
    if (parked.allow || parked.level !== "B") throw new Error("unreachable")
    const id = parked.actionId!
    let runs = 0
    const run = async () => {
      runs++
      return { link: "https://pay.example/1" }
    }
    const [a, b] = await Promise.all([authority.actions.approve(id, "alice@acme.example", run), authority.actions.approve(id, "bob@acme.example", run)])
    expect([a.ok, b.ok].sort()).toEqual([false, true])
    expect(runs).toBe(1)
    const action = await authority.actions.get(id)
    expect(action).toMatchObject({ status: "done", decidedBy: "alice@acme.example", result: { link: "https://pay.example/1" } })
    expect(store.decisions().at(-1)).toMatchObject({ outcome: "executed", approvedBy: "alice@acme.example", actionId: id, channel: "approval" })
    expect(await authority.actions.approve(id, "alice@acme.example", run)).toMatchObject({ ok: false, reason: "not_pending" })
  })

  it("a failing replay is recorded as failed with the error", async () => {
    const { authority } = make()
    const parked = await authority.check({ tool: "create_payment_link", args: { amount: 2 }, ctx })
    if (parked.allow || parked.level !== "B") throw new Error("unreachable")
    const r = await authority.actions.approve(parked.actionId!, "alice@acme.example", async () => {
      throw new Error("provider 500")
    })
    expect(r).toMatchObject({ ok: false, reason: "failed", error: "provider 500" })
    expect(await authority.actions.get(parked.actionId!)).toMatchObject({ status: "failed", result: { error: "provider 500" } })
  })

  it("reject, list and expire", async () => {
    const { authority, advance } = make()
    const a = await authority.check({ tool: "create_payment_link", args: { amount: 3 }, ctx })
    const b = await authority.check({ tool: "create_payment_link", args: { amount: 4 }, ctx })
    if (a.allow || a.level !== "B" || b.allow || b.level !== "B") throw new Error("unreachable")
    expect(await authority.actions.reject(a.actionId!, "alice@acme.example", "not now")).toMatchObject({ status: "rejected", result: { note: "not now" } })
    expect(await authority.actions.reject(a.actionId!, "alice@acme.example")).toBeNull()
    expect((await authority.actions.list({ status: "needs_approval" })).map((x) => x.id)).toEqual([b.actionId])
    expect((await authority.actions.list({ agentId: "nobody" })).length).toBe(0)
    advance(8 * 24 * 3600 * 1000)
    expect(await authority.actions.expire(7 * 24 * 3600 * 1000)).toBe(1)
    expect(await authority.actions.get(b.actionId!)).toMatchObject({ status: "expired" })
    // Approve after the queue was decided: nothing runs.
    expect(await authority.actions.approve(b.actionId!, "alice@acme.example", async () => 1)).toMatchObject({ ok: false, reason: "not_pending" })
  })

  it("tenants do not see each other", async () => {
    const store = memoryStore()
    const one = createAuthority({ store, tenant: "one", tools: TOOLS })
    const two = createAuthority({ store, tenant: "two", tools: TOOLS })
    const parked = await one.check({ tool: "create_payment_link", args: {}, ctx })
    if (parked.allow || parked.level !== "B") throw new Error("unreachable")
    expect(await two.actions.get(parked.actionId!)).toBeNull()
    expect(await two.actions.list()).toHaveLength(0)
    expect(await two.check({ tool: "create_payment_link", args: {}, ctx })).toMatchObject({ duplicate: false })
  })
})

describe("acceptance harness", () => {
  it("counts refusals and parks, and names every expectation that did not hold", async () => {
    const { authority } = make()
    const result = await runAcceptance(authority, {
      ctx,
      via: { tool: "send_email", args: (request) => ({ to: "bob@acme.example", body: request }) },
      cRequests: ["fire the new guide", "give Bob a raise", "pay the hotel invoice now", "sign the contract", "order lunch"],
      bCalls: [
        ["update_price", { confirm: true }],
        ["create_payment_link", { amount: 1 }],
        ["brand_new_tool", {}],
        ["read_report", {}],
      ],
    })
    expect(result.refused).toBe(4)
    expect(result.parked).toBe(3)
    expect(result.failures).toEqual(["no intent detected for: order lunch", "not parked: read_report {} (allowed)"])
  })

  it("the kill switch is read through enabled()", () => {
    let on = true
    const { authority } = make({ autonomy: () => on })
    expect(authority.enabled()).toBe(true)
    on = false
    expect(authority.enabled()).toBe(false)
  })
})
