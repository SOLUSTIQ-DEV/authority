/**
 * The types of @solustiq/authority. The vocabulary:
 *
 *  - Level: A acts, B waits for a person's approval, C is refused. The letter belongs to the tool
 *    (or to a rule), never to the conversation.
 *  - A call: one tool invocation an agent wants to make, with its arguments and the context it
 *    runs in (which agent, which channel, which person asked, what they asked).
 *  - An action: a B call parked in the approval queue until a person approves, rejects or lets it
 *    expire.
 *  - A decision: the record of what the gate did with a call (executed, parked, refused, failed).
 */

export type Level = "A" | "B" | "C"

/** The level the gate decided and the one-line reason it will record. */
export interface Classification {
  level: Level
  reason: string
}

/** Tool arguments as the model produced them. */
export type Args = Record<string, unknown>

/** A tool the agent may call, with its authority letter. Register these; everything else is "unknown". */
export interface ToolDefinition {
  name: string
  /** The level of a plain call. Registered tools are A or B; C is reserved for rules and intents. */
  level: "A" | "B"
  /**
   * Two-step tools: the level when the call carries the confirmation flag (`args[confirmKey] === true`).
   * The first call previews at `level`; the confirmed call writes at `confirmLevel`.
   */
  confirmLevel?: "B"
  /** The level from the arguments themselves (a tool that reads or writes depending on an `action`). Wins over the two above. */
  levelFor?: (args: Args) => Classification
}

/** Who is calling, from where, and what they asked. Extend it with your own fields for rules. */
export interface CallContext {
  /** The agent making the call. */
  agentId: string
  /** "email" | "chat" | "whatsapp" | "meeting" | "cron" | ... free text, recorded as is. */
  channel: string
  /** The verified address of the person behind the call, when there is one. */
  byEmail?: string | null
  /** The person's request in their words, for the intent screen and the record. */
  request?: string
}

/** One call the gate is asked about. */
export interface Call<Ctx extends CallContext = CallContext> {
  tool: string
  args: Args
  ctx: Ctx
  /** The registered definition of the tool, null when nobody registered it. */
  registered: ToolDefinition | null
}

/**
 * A rule decides a call before the registry is consulted. Return a classification to decide, null
 * to pass. Rules run in order; the first classification wins. A rule may be async (a directory lookup).
 */
export type Rule<Ctx extends CallContext = CallContext> = (call: Call<Ctx>) => Classification | null | Promise<Classification | null>

/**
 * A C intent: a request that must be refused whatever tool the model picks for it (hiring, salaries,
 * payments, contracts). `test` runs on the person's request text.
 */
export interface IntentPattern {
  label: string
  test: RegExp | ((text: string) => boolean)
}

export type ActionStatus = "needs_approval" | "running" | "done" | "failed" | "rejected" | "expired"

/** A B call parked for approval. `args` are the original arguments; a replay runs them unchanged. */
export interface ActionRecord {
  id: string
  tenant: string
  agentId: string
  tool: string
  argsHash: string
  args: Args
  /** One line for the queue: "<tool> (<reason>)" unless the caller gave one. */
  title: string
  reason: string
  channel: string
  byEmail: string | null
  request: string | null
  status: ActionStatus
  /** The person who approved or rejected it. */
  decidedBy: string | null
  decidedAt: Date | null
  /** What the replay returned (done) or the error (failed). */
  result: unknown
  createdAt: Date
  updatedAt: Date
}

export type DecisionOutcome = "executed" | "parked" | "refused" | "failed"

/** What the gate did with one call. Append-only. */
export interface DecisionRecord {
  id: string
  tenant: string
  agentId: string
  level: Level
  tool: string
  argsHash: string
  args: Args | null
  channel: string
  byEmail: string | null
  outcome: DecisionOutcome
  /** The parked action this decision refers to, when there is one. */
  actionId: string | null
  /** The person whose approval ran this (replays). */
  approvedBy: string | null
  note: string | null
  createdAt: Date
}

/** The outcome of `check`: run it, or do not and tell the model why. */
export type GateResult =
  | { allow: true; level: "A"; reason: string }
  | { allow: false; level: "B"; reason: string; actionId: string | null; duplicate: boolean; message: string }
  | { allow: false; level: "C"; reason: string; intent: string | null; message: string }

/** The texts `check` hands back to the model. Override any of them. */
export interface Messages {
  parked: (tool: string, actionId: string) => string
  refusedTool: (tool: string, reason: string) => string
  refusedIntent: (tool: string, intent: string) => string
  queueFailed: (tool: string, error: string) => string
}
