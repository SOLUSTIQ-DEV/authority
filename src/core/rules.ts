import type { Args, CallContext, Classification, Rule } from "./types.js"

const norm = (s: unknown): string => (typeof s === "string" ? s.trim().toLowerCase() : "")

/**
 * A messaging tool is A when the recipient is in the company's directory (or is the person who asked),
 * B otherwise. With no recipient at all the call is B: the model must say where it is sending.
 */
export function directoryRecipientRule<Ctx extends CallContext>(options: {
  tool: string
  /** The argument that carries the recipient. Default "to". */
  field?: string
  directory: (ctx: Ctx) => string[] | Promise<string[]>
  /** Treat the caller's own address as a team recipient. Default true. */
  selfOk?: boolean
}): Rule<Ctx> {
  const field = options.field ?? "to"
  const selfOk = options.selfOk ?? true
  // Synchronous when the directory is (so classifySync can use it), a promise otherwise.
  return (call) => {
    if (call.tool !== options.tool) return null
    const raw = norm(call.args[field])
    const to = raw.includes("@") ? raw : selfOk ? norm(call.ctx.byEmail) : ""
    if (!to) return { level: "B", reason: "no recipient" }
    if (selfOk && to === norm(call.ctx.byEmail)) return { level: "A", reason: "team recipient" }
    const decide = (known: string[]): Classification => (known.map(norm).includes(to) ? { level: "A", reason: "team recipient" } : { level: "B", reason: "external recipient" })
    const dir = options.directory(call.ctx)
    return isPromise(dir) ? dir.then(decide) : decide(dir)
  }
}

const isPromise = <T>(v: T | Promise<T>): v is Promise<T> => !!v && typeof (v as Promise<T>).then === "function"

/** Some tools wait for approval until a date (a new agent's first months, a new connector's first week). */
export function probationRule<Ctx extends CallContext>(options: { tools: string[]; until: Date | (() => Date); reason?: string; clock?: () => Date }): Rule<Ctx> {
  const tools = new Set(options.tools)
  const clock = options.clock ?? (() => new Date())
  return (call) => {
    if (!tools.has(call.tool)) return null
    const until = typeof options.until === "function" ? options.until() : options.until
    if (clock().getTime() >= until.getTime()) return null
    return { level: "B", reason: options.reason ?? "probation" }
  }
}

/** Fixed letters for named tools, in front of the registry (a quick override without re-registering). */
export function fixedRule<Ctx extends CallContext>(levels: Record<string, Classification>): Rule<Ctx> {
  return (call) => levels[call.tool] ?? null
}

/** Refuse a tool outright when an argument predicate holds (a transfer above a limit, a delete of a protected record). */
export function refuseWhenRule<Ctx extends CallContext>(options: { tool: string; when: (args: Args, ctx: Ctx) => boolean; reason: string }): Rule<Ctx> {
  return (call) => (call.tool === options.tool && options.when(call.args, call.ctx) ? { level: "C", reason: options.reason } : null)
}
