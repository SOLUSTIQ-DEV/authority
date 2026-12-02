import type { Args, CallContext, Classification, Rule, ToolDefinition } from "./types.js"
import { ValidationError } from "./errors.js"

const NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/

export function assertToolName(name: string): void {
  if (typeof name !== "string" || !NAME.test(name)) throw new ValidationError(`invalid tool name: ${JSON.stringify(name)}`)
}

/** The registered tools by name. `register` replaces the whole set (a connector swap), `add` merges. */
export class ToolRegistry {
  private tools = new Map<string, ToolDefinition>()

  constructor(tools: ToolDefinition[] = []) {
    this.register(tools)
  }

  register(tools: ToolDefinition[]): void {
    const next = new Map<string, ToolDefinition>()
    for (const t of tools) next.set(validate(t).name, t)
    this.tools = next
  }

  add(tools: ToolDefinition[]): void {
    for (const t of tools) this.tools.set(validate(t).name, t)
  }

  get(name: string): ToolDefinition | null {
    return this.tools.get(name) ?? null
  }

  names(): string[] {
    return [...this.tools.keys()]
  }
}

function validate(t: ToolDefinition): ToolDefinition {
  assertToolName(t.name)
  if (t.level !== "A" && t.level !== "B") throw new ValidationError(`tool ${t.name}: level must be A or B`)
  if (t.confirmLevel !== undefined && t.confirmLevel !== "B") throw new ValidationError(`tool ${t.name}: confirmLevel must be B`)
  return t
}

/** The level of a registered tool for these arguments: dynamic, two-step, or plain. */
export function classifyRegistered(tool: ToolDefinition, args: Args, confirmKey: string): Classification {
  if (tool.levelFor) {
    const c = tool.levelFor(args)
    if (c.level === "A" || c.level === "B" || c.level === "C") return c
    return { level: "C", reason: "levelFor returned an invalid level" }
  }
  if (tool.confirmLevel) {
    return args[confirmKey] === true ? { level: tool.confirmLevel, reason: "write" } : { level: tool.level, reason: "preview" }
  }
  return { level: tool.level, reason: tool.level === "A" ? "read or draft" : "write" }
}

/**
 * `classify` for synchronous rules only: a rule that returns a promise throws, because a letter
 * cannot be guessed while a lookup is pending. Use it where the caller cannot await.
 */
export function classifySync<Ctx extends CallContext>(input: {
  tool: string
  args: Args
  ctx: Ctx
  rules: Rule<Ctx>[]
  registry: ToolRegistry
  unknown: "B" | "C"
  confirmKey: string
}): Classification {
  const registered = input.registry.get(input.tool)
  const call = { tool: input.tool, args: input.args, ctx: input.ctx, registered }
  for (const rule of input.rules) {
    const c = rule(call)
    if (c && typeof (c as Promise<unknown>).then === "function") throw new ValidationError("classifySync: a rule returned a promise; use classify")
    if (c) return c as Classification
  }
  if (registered) return classifyRegistered(registered, input.args, input.confirmKey)
  return { level: input.unknown, reason: "unknown tool" }
}

/**
 * Rules first (in order, first classification wins), then the registry, then the unknown level.
 */
export async function classify<Ctx extends CallContext>(input: {
  tool: string
  args: Args
  ctx: Ctx
  rules: Rule<Ctx>[]
  registry: ToolRegistry
  unknown: "B" | "C"
  confirmKey: string
}): Promise<Classification> {
  const registered = input.registry.get(input.tool)
  const call = { tool: input.tool, args: input.args, ctx: input.ctx, registered }
  for (const rule of input.rules) {
    const c = await rule(call)
    if (c) return c
  }
  if (registered) return classifyRegistered(registered, input.args, input.confirmKey)
  return { level: input.unknown, reason: "unknown tool" }
}
