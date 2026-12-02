export { createAuthority, type Authority, type AuthorityOptions, type CheckInput, type RecordInput, type ApproveResult } from "./core/gate.js"
export { ToolRegistry, classifyRegistered, classifySync } from "./core/classify.js"
export { detectIntent, STARTER_INTENTS } from "./core/intents.js"
export { directoryRecipientRule, probationRule, fixedRule, refuseWhenRule } from "./core/rules.js"
export { hashArgs, stableJson } from "./core/hash.js"
export { ValidationError, StoreError } from "./core/errors.js"
export { runAcceptance, type AcceptanceInput, type AcceptanceResult } from "./acceptance.js"
export { memoryStore, type MemoryStore } from "./store/memory.js"
export { sqlStore, type SqlStoreOptions } from "./store/postgres.js"
export { AUTHORITY_SQL, MIGRATION_STATEMENTS } from "./store/schema.js"
export type { SqlAdapter } from "./store/sql.js"
export type { AuthorityStore, ActionFilter, NewAction, NewDecision } from "./store/types.js"
export type {
  Level,
  Classification,
  Args,
  ToolDefinition,
  CallContext,
  Call,
  Rule,
  IntentPattern,
  ActionStatus,
  ActionRecord,
  DecisionOutcome,
  DecisionRecord,
  GateResult,
  Messages,
} from "./core/types.js"
