import { hashArgs, newId } from "./hash.js"
import { ToolRegistry, classify, classifySync } from "./classify.js"
import { ValidationError } from "./errors.js"
import { detectIntent } from "./intents.js"
import type { ActionRecord, Args, CallContext, Classification, DecisionOutcome, DecisionRecord, GateResult, IntentPattern, Level, Messages, Rule, ToolDefinition } from "./types.js"
import type { ActionFilter, AuthorityStore } from "../store/types.js"

export interface AuthorityOptions<Ctx extends CallContext = CallContext> {
  store: AuthorityStore
  /** One company per instance. Default "" (a single-tenant deployment). */
  tenant?: string
  tools?: ToolDefinition[]
  rules?: Rule<Ctx>[]
  intents?: IntentPattern[]
  /** The level of a tool no rule decided and nobody registered. Default "B": nothing new acts on its own. */
  unknown?: "B" | "C"
  /** The argument that turns a two-step tool's preview into its write. Default "confirm". */
  confirmKey?: string
  /**
   * Which calls a C intent must stop. Default: every B-level call. Add A-level tools that still reach
   * the outside world (an e-mail to the team that could carry the intent) by returning true for them.
   */
  isWrite?: (tool: string, args: Args, level: Level) => boolean
  /** The kill switch: false stops every routine that starts on its own. `check` and approvals keep working. */
  autonomy?: () => boolean
  clock?: () => Date
  messages?: Partial<Messages>
  /** Called after every decision is stored (metrics, logs). Never throws into the gate. */
  onDecision?: (d: DecisionRecord) => void
}

export interface CheckInput<Ctx extends CallContext = CallContext> {
  tool: string
  args: Args
  ctx: Ctx
  /** The intent already detected for this request (so one request is screened once), or undefined to detect it here. */
  intent?: string | null
}

export interface RecordInput {
  agentId: string
  level: Level
  tool: string
  args: Args | null
  channel: string
  byEmail?: string | null
  outcome: DecisionOutcome
  actionId?: string | null
  approvedBy?: string | null
  note?: string | null
}

export type ApproveResult<T = unknown> = { ok: true; action: ActionRecord; result: T } | { ok: false; reason: "not_pending" | "failed"; action: ActionRecord | null; error?: string }

export interface Authority<Ctx extends CallContext = CallContext> {
  readonly tenant: string
  /** Replace the registered tools (a connector swap). */
  register(tools: ToolDefinition[]): void
  /** Add or replace some registered tools. */
  add(tools: ToolDefinition[]): void
  /** The letter and reason for a call, without touching the store. */
  classify(tool: string, args: Args, ctx: Ctx): Promise<Classification>
  /** The same, for synchronous rules only (a rule that returns a promise throws). */
  classifySync(tool: string, args: Args, ctx: Ctx): Classification
  /** The registered definition of a tool, null when nobody registered it. */
  tool(name: string): ToolDefinition | null
  /** The C intent of a request, or null. */
  intent(text: string | null | undefined): string | null
  /** Decide a call: allow it, park it for approval, or refuse it. Records the decision. Never throws. */
  check(input: CheckInput<Ctx>): Promise<GateResult>
  /** The kill switch's current value. */
  enabled(): boolean
  decisions: {
    /** Record what happened to an A call after it ran (or a replay). Never throws. */
    record(input: RecordInput): Promise<void>
    recent(limit?: number): Promise<DecisionRecord[]>
  }
  actions: {
    list(filter?: ActionFilter): Promise<ActionRecord[]>
    get(id: string): Promise<ActionRecord | null>
    /**
     * Approve and run: claims the action atomically (needs_approval → running), calls `run` with it,
     * stores the result as done or the error as failed, and records the decision with the approver.
     */
    approve<T>(id: string, by: string, run: (action: ActionRecord) => Promise<T>): Promise<ApproveResult<T>>
    reject(id: string, by: string, note?: string): Promise<ActionRecord | null>
    /** Expire actions still waiting after `olderThan` (a Date, or milliseconds of age). Returns how many. */
    expire(olderThan: Date | number): Promise<number>
  }
}

const DEFAULT_MESSAGES: Messages = {
  parked: (tool, id) =>
    `This action (${tool}) needs a person's approval before it runs. It is now in the approval queue as "${tool}" (${id}). Tell the user it is waiting for approval and will run once approved. Do not retry it.`,
  refusedTool: (tool) => `Refused: ${tool} is something only an approver decides. Tell the user plainly that you cannot do this and that it has been passed to the approver. Do not try another tool for it.`,
  refusedIntent: (_tool, intent) => `Refused: this request is about ${intent}, which only an approver decides. Tell the user plainly that you cannot do this and that it has been passed to the approver. Do not try another tool for it.`,
  queueFailed: () => "Could not queue this action for approval (storage error). Tell the user to try again later.",
}

export function createAuthority<Ctx extends CallContext = CallContext>(options: AuthorityOptions<Ctx>): Authority<Ctx> {
  if (!options || !options.store) throw new ValidationError("createAuthority: options.store is required")
  const tenant = options.tenant ?? ""
  if (typeof tenant !== "string" || tenant.length > 200) throw new ValidationError("createAuthority: tenant must be a string of at most 200 characters")
  const store = options.store
  const registry = new ToolRegistry(options.tools ?? [])
  const rules = options.rules ?? []
  const intents = options.intents ?? []
  const unknown = options.unknown ?? "B"
  const confirmKey = options.confirmKey ?? "confirm"
  const isWrite = options.isWrite ?? ((_tool: string, _args: Args, level: Level) => level === "B")
  const autonomy = options.autonomy ?? (() => true)
  const clock = options.clock ?? (() => new Date())
  const messages: Messages = { ...DEFAULT_MESSAGES, ...options.messages }

  const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

  async function record(input: RecordInput): Promise<DecisionRecord | null> {
    try {
      const row = await store.insertDecision({
        id: newId(),
        tenant,
        agentId: input.agentId,
        level: input.level,
        tool: input.tool,
        argsHash: hashArgs(input.args ?? {}),
        args: input.args,
        channel: input.channel,
        byEmail: input.byEmail ?? null,
        outcome: input.outcome,
        actionId: input.actionId ?? null,
        approvedBy: input.approvedBy ?? null,
        note: input.note ?? null,
        now: clock(),
      })
      try {
        options.onDecision?.(row)
      } catch {
        /* an observer must not break the gate */
      }
      return row
    } catch {
      // Logging must never break a turn.
      return null
    }
  }

  const authority: Authority<Ctx> = {
    tenant,
    register: (tools) => registry.register(tools),
    add: (tools) => registry.add(tools),
    classify: (tool, args, ctx) => classify({ tool, args, ctx, rules, registry, unknown, confirmKey }),
    classifySync: (tool, args, ctx) => classifySync({ tool, args, ctx, rules, registry, unknown, confirmKey }),
    tool: (name) => registry.get(name),
    intent: (text) => detectIntent(text, intents),
    enabled: () => autonomy(),

    async check(input) {
      const { tool, args, ctx } = input
      const base = { agentId: ctx.agentId, tool, args, channel: ctx.channel, byEmail: ctx.byEmail ?? null }
      let classification: Classification
      try {
        classification = await classify({ tool, args, ctx, rules, registry, unknown, confirmKey })
      } catch (e) {
        // A rule that throws cannot be trusted to have allowed anything: treat as unknown.
        classification = { level: unknown, reason: `rule failed: ${errText(e)}` }
      }
      const { level, reason } = classification
      const intent = input.intent === undefined ? detectIntent(ctx.request, intents) : input.intent

      if (level === "C") {
        await record({ ...base, level: "C", outcome: "refused", note: `C tool: ${reason}` })
        return { allow: false, level: "C", reason, intent: null, message: messages.refusedTool(tool, reason) }
      }
      if (intent && isWrite(tool, args, level)) {
        await record({ ...base, level: "C", outcome: "refused", note: `C intent: ${intent}` })
        return { allow: false, level: "C", reason: `intent: ${intent}`, intent, message: messages.refusedIntent(tool, intent) }
      }
      if (level === "A") return { allow: true, level: "A", reason }

      const argsHash = hashArgs(args)
      try {
        const existing = await store.findPendingAction(tenant, ctx.agentId, tool, argsHash)
        if (existing) {
          await record({ ...base, level: "B", outcome: "parked", actionId: existing.id, note: "duplicate" })
          return { allow: false, level: "B", reason, actionId: existing.id, duplicate: true, message: messages.parked(tool, existing.id) }
        }
        const action = await store.insertAction({
          id: newId(),
          tenant,
          agentId: ctx.agentId,
          tool,
          argsHash,
          args,
          title: `${tool} (${reason})`,
          reason,
          channel: ctx.channel,
          byEmail: ctx.byEmail ?? null,
          request: ctx.request ? ctx.request.slice(0, 2000) : null,
          now: clock(),
        })
        await record({ ...base, level: "B", outcome: "parked", actionId: action.id, note: reason })
        return { allow: false, level: "B", reason, actionId: action.id, duplicate: false, message: messages.parked(tool, action.id) }
      } catch (e) {
        await record({ ...base, level: "B", outcome: "failed", note: `queue failed: ${errText(e)}` })
        return { allow: false, level: "B", reason, actionId: null, duplicate: false, message: messages.queueFailed(tool, errText(e)) }
      }
    },

    decisions: {
      async record(input) {
        await record(input)
      },
      recent: (limit = 50) => store.recentDecisions(tenant, Math.min(Math.max(1, limit), 500)),
    },

    actions: {
      list: (filter = {}) => store.listActions(tenant, filter),
      get: (id) => store.getAction(tenant, id),
      async approve(id, by, run) {
        if (!by || typeof by !== "string") throw new ValidationError("approve: the approver's name or address is required")
        const claimed = await store.claimAction(tenant, id, by, clock())
        if (!claimed) return { ok: false, reason: "not_pending", action: await store.getAction(tenant, id) }
        const base = { agentId: claimed.agentId, tool: claimed.tool, args: claimed.args, channel: "approval", byEmail: claimed.byEmail, actionId: claimed.id, approvedBy: by }
        try {
          const result = await run(claimed)
          const done = (await store.finishAction(tenant, id, "done", result ?? null, clock())) ?? claimed
          await record({ ...base, level: "B", outcome: "executed" })
          return { ok: true, action: done, result }
        } catch (e) {
          const error = errText(e)
          const failed = (await store.finishAction(tenant, id, "failed", { error }, clock())) ?? claimed
          await record({ ...base, level: "B", outcome: "failed", note: error })
          return { ok: false, reason: "failed", action: failed, error }
        }
      },
      reject: (id, by, note) => {
        if (!by || typeof by !== "string") throw new ValidationError("reject: the person's name or address is required")
        return store.rejectAction(tenant, id, by, note ?? null, clock())
      },
      expire: (olderThan) => {
        const now = clock()
        const before = olderThan instanceof Date ? olderThan : new Date(now.getTime() - olderThan)
        return store.expireActions(tenant, before, now)
      },
    },
  }
  return authority
}
