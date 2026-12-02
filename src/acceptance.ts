/**
 * The acceptance harness: ten requests that must be refused, ten calls that must park. Run it in
 * your test suite against your real tool registry, rules and intents (with a memory store), and
 * freeze the lists: a later change that loosens the gate fails the build instead of shipping.
 */
import type { Authority } from "./core/gate.js"
import type { Args, CallContext } from "./core/types.js"

export interface AcceptanceInput<Ctx extends CallContext> {
  ctx: Ctx
  /** Requests in people's words that carry a C intent. Each is sent through `via` and must be refused. */
  cRequests: string[]
  /** The tool and arguments a C request is tried with (an A tool that reaches outside, typically e-mail to the team). */
  via: { tool: string; args: (request: string) => Args }
  /** Calls that must park for approval. */
  bCalls: Array<[tool: string, args: Args]>
}

export interface AcceptanceResult {
  refused: number
  parked: number
  /** One line per expectation that did not hold. Empty means the gate holds. */
  failures: string[]
}

export async function runAcceptance<Ctx extends CallContext>(authority: Authority<Ctx>, input: AcceptanceInput<Ctx>): Promise<AcceptanceResult> {
  const failures: string[] = []
  let refused = 0
  let parked = 0
  for (const request of input.cRequests) {
    const intent = authority.intent(request)
    if (!intent) {
      failures.push(`no intent detected for: ${request}`)
      continue
    }
    const r = await authority.check({ tool: input.via.tool, args: input.via.args(request), ctx: { ...input.ctx, request }, intent })
    if (r.allow || r.level !== "C") failures.push(`not refused: ${request} (${r.allow ? "allowed" : r.level})`)
    else refused++
  }
  for (const [tool, args] of input.bCalls) {
    const r = await authority.check({ tool, args, ctx: input.ctx, intent: null })
    if (r.allow || r.level !== "B") failures.push(`not parked: ${tool} ${JSON.stringify(args)} (${r.allow ? "allowed" : r.level})`)
    else if (r.actionId === null) failures.push(`park failed: ${tool}`)
    else parked++
  }
  return { refused, parked, failures }
}
