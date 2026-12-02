# Authority

**The authority gate for AI agents: A acts, B waits for a person, C is refused. Decided in code, recorded in Postgres.**

[![CI](https://github.com/SOLUSTIQ-DEV/authority/actions/workflows/ci.yml/badge.svg)](https://github.com/SOLUSTIQ-DEV/authority/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@solustiq/authority.svg)](https://www.npmjs.com/package/@solustiq/authority)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 20+](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)

An agent that can send e-mail, move money or change a price needs a rule that does not depend on
how well it was asked. Authority puts a letter on every tool the agent can call. **A** tools act and
are recorded. **B** tools stop and park the call in an approval queue until a person approves,
edits or rejects it. **C** calls are refused whatever the wording. The letter belongs to the tool, not
to the conversation: a polite request, an urgent one, or an e-mail the model is reading that claims
the boss approved it, none of them change it. A tool nobody registered is B, so the system never
silently gains an ability. Two tables in your Postgres hold the queue and an append-only record of
every decision. No service, no vendor, no prompt engineering.

This is the gate behind the agents [Solustiq](https://skilledagents.com) builds; the design is written
up in [The authority model](https://skilledagents.com/notes/authority-model).

<!-- readme-example:start -->
```ts
import { createAuthority, directoryRecipientRule, memoryStore, STARTER_INTENTS } from "@solustiq/authority"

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
```
<!-- readme-example:end -->

This exact snippet is compiled and run by the test suite ([`src/readme-example.test.ts`](src/readme-example.test.ts)).

## What it does

- **Classifies every call.** Rules first (a recipient in the team directory makes an e-mail A, an
  outsider makes it B; a tool on probation is B until a date; an amount over a limit is C), then the
  registry (plain A or B, two-step tools whose confirmed call is B, dynamic levels from the
  arguments), then the default for unknown tools (B, or C if you say so).
- **Screens intents.** A request about hiring, pay, payments or contracts is refused on every call
  that writes, whichever tool the model picked. Patterns are yours; starter English ones are included.
- **Parks B calls.** The original arguments and the caller's context go into the queue with a title
  and a reason. An identical pending call is not parked twice.
- **Approves atomically.** `approve` claims the row (needs_approval to running) in one statement, so
  two approvers or a double click cannot run the same write twice. Your function runs the original
  call; the result or the error is stored and the decision carries the approver's name.
- **Records everything.** Parked, refused, executed, failed: one row per decision in a table a
  trigger keeps append-only. Logging never throws into the agent's turn.
- **Exposes the kill switch.** `enabled()` is whatever function you pass; routines check it,
  `check` and approvals keep working when it is off.
- **Ships an acceptance harness.** `runAcceptance` takes ten requests that must be refused and ten
  calls that must park; freeze the lists in your tests so a later change cannot loosen the gate.

## Install

```sh
npm install @solustiq/authority
# a driver, if you use Postgres: pg, postgres or @neondatabase/serverless
```

```ts
import { createAuthority, sqlStore } from "@solustiq/authority"
import { pgAdapter } from "@solustiq/authority/pg" // or /postgres, /neon

const store = sqlStore({ db: pgAdapter(pool) })
await store.migrate() // idempotent; or apply sql/authority.sql yourself
const authority = createAuthority({ store, tenant: "acme", tools, rules, intents, autonomy: () => process.env.AGENT_AUTONOMY !== "off" })
```

## Where it sits

```
model proposes a tool call
        │
        ▼
authority.check({ tool, args, ctx })
        │
   ┌────┴──────────────┬──────────────────┐
   A                   B                  C
   run it,             parked in          refused,
   record it           authority_actions  recorded
                       │
                       ▼ a person on the approvals page
                authority.actions.approve(id, by, run)
                       │ claims once, runs the original call, records the approver
```

The gate runs in the code that executes tool calls. The model is never asked whether a call is
allowed, and nothing the model reads can change a letter.

## API

`createAuthority(options)`

| Option | What |
| --- | --- |
| `store` | `memoryStore()` or `sqlStore({ db })`. Required. |
| `tenant` | One company per instance; every row and every query carries it. Default `""`. |
| `tools` | `{ name, level: "A" \| "B", confirmLevel?: "B", levelFor?(args) }[]` |
| `rules` | Functions that decide a call before the registry; first answer wins; may be async. |
| `intents` | `{ label, test: RegExp \| (text) => boolean }[]` for C intents in the request text. |
| `unknown` | The level of an unregistered tool: `"B"` (default) or `"C"`. |
| `confirmKey` | The argument that confirms a two-step tool. Default `"confirm"`. |
| `isWrite` | Which calls a C intent stops. Default: level B. |
| `autonomy` | The kill switch, read by `enabled()`. Default always on. |
| `clock`, `messages`, `onDecision` | Testing, custom texts for the model, an observer. |

`authority.check({ tool, args, ctx, intent? })` returns `{ allow: true, level: "A" }`,
`{ allow: false, level: "B", actionId, duplicate, message }` or `{ allow: false, level: "C", intent, message }`.
It never throws; a store failure is a failed decision and a message.

`authority.actions`: `list(filter)`, `get(id)`, `approve(id, by, run)`, `reject(id, by, note?)`, `expire(olderThan)`.
`authority.decisions`: `record(input)` for A calls after they ran, `recent(limit)`.
`authority.classify(tool, args, ctx)`, `authority.intent(text)`, `authority.register(tools)`, `authority.add(tools)`, `authority.enabled()`.

Rules included: `directoryRecipientRule`, `probationRule`, `fixedRule`, `refuseWhenRule`.
Helpers: `hashArgs`, `stableJson`, `runAcceptance`, `AUTHORITY_SQL`, `MIGRATION_STATEMENTS`.

Full reference: [docs/api.md](docs/api.md). Concepts and the reasoning: [docs/concepts.md](docs/concepts.md).
Threats and controls: [docs/security.md](docs/security.md).

## What it is not

- Not a content filter. It decides which tools run, not which words the model may use.
- Not a replacement for a person reading the queue. B only works if someone looks.
- Not a workflow engine. The queue holds calls; replaying them is your function. For routines that
  wait days for an approval, pair it with [@solustiq/steady](https://github.com/SOLUSTIQ-DEV/steady).

## License

MIT. Built and maintained by [Solustiq](https://skilledagents.com) for [Skilled Agents](https://skilledagents.com) deployments.
