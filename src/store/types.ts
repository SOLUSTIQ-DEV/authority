import type { ActionRecord, ActionStatus, Args, DecisionOutcome, DecisionRecord, Level } from "../core/types.js"

export interface NewAction {
  id: string
  tenant: string
  agentId: string
  tool: string
  argsHash: string
  args: Args
  title: string
  reason: string
  channel: string
  byEmail: string | null
  request: string | null
  now: Date
}

export interface NewDecision {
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
  actionId: string | null
  approvedBy: string | null
  note: string | null
  now: Date
}

export interface ActionFilter {
  status?: ActionStatus | ActionStatus[]
  agentId?: string
  /**
   * Only actions whose last status change is before this time. With status "running" it finds the
   * ones left behind by a process that died; the library never runs them again on its own.
   */
  updatedBefore?: Date
  /** Default 50, at most 500. */
  limit?: number
}

/**
 * What the library needs from storage. Every method is one atomic operation: a claim is a single
 * conditional update, so two approvers cannot both run the same action. Methods throw on failure;
 * the gate turns a throw into a failed decision.
 */
export interface AuthorityStore {
  insertDecision(d: NewDecision): Promise<DecisionRecord>
  recentDecisions(tenant: string, limit: number): Promise<DecisionRecord[]>

  /** The action waiting for approval with the same agent, tool and arguments, or null. */
  findPendingAction(tenant: string, agentId: string, tool: string, argsHash: string): Promise<ActionRecord | null>
  insertAction(a: NewAction): Promise<ActionRecord>
  getAction(tenant: string, id: string): Promise<ActionRecord | null>
  /** needs_approval → running, with the approver's name; null when the action was not waiting. */
  claimAction(tenant: string, id: string, by: string, now: Date): Promise<ActionRecord | null>
  /** running → done | failed, with the result or the error. */
  finishAction(tenant: string, id: string, status: "done" | "failed", result: unknown, now: Date): Promise<ActionRecord | null>
  /** needs_approval → rejected; null when the action was not waiting. */
  rejectAction(tenant: string, id: string, by: string, note: string | null, now: Date): Promise<ActionRecord | null>
  listActions(tenant: string, filter: ActionFilter): Promise<ActionRecord[]>
  /** needs_approval created before `before` → expired. Returns how many. */
  expireActions(tenant: string, before: Date, now: Date): Promise<number>
}
