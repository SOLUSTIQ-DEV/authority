# Authority

**The authority gate for AI agents: A acts, B waits for a person, C is refused. Decided in code, recorded in Postgres.**

[![CI](https://github.com/SOLUSTIQ-DEV/authority/actions/workflows/ci.yml/badge.svg)](https://github.com/SOLUSTIQ-DEV/authority/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@solustiq/authority.svg)](https://www.npmjs.com/package/@solustiq/authority)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/SOLUSTIQ-DEV/authority/blob/main/LICENSE)

An agent that can send e-mail, move money or change a price needs a rule that does not depend on
how well it was asked. Authority puts a letter on every tool: A tools act and are recorded, B tools
park in an approval queue until a person decides, C calls are refused whatever the wording. A tool
nobody registered is B. Two tables in your Postgres hold the queue and an append-only record of
every decision.

```ts
import { createAuthority, sqlStore } from "@solustiq/authority"
import { pgAdapter } from "@solustiq/authority/pg"

const authority = createAuthority({
  store: sqlStore({ db: pgAdapter(pool) }),
  tools: [
    { name: "read_report", level: "A" },
    { name: "update_price", level: "A", confirmLevel: "B" },
    { name: "create_payment_link", level: "B" },
  ],
})

const gate = await authority.check({ tool: "create_payment_link", args: { amount: 120 }, ctx: { agentId: "betty", channel: "chat" } })
// gate.allow === false, gate.level === "B": parked; hand gate.message to the model

await authority.actions.approve(gate.actionId!, "alice@acme.example", (action) => createLink(action.args))
```

- [Concepts](concepts.md): letters, unknown is B, two-step tools, rules, intents, the queue, decisions, tenants, the kill switch.
- [API](api.md): every option and method.
- [Security](security.md): threats, controls, and what stays yours.

Built and maintained by [Solustiq](https://skilledagents.com) for Skilled Agents deployments. The
design is written up in [The authority model](https://skilledagents.com/notes/authority-model).
Pairs with [@solustiq/steady](https://github.com/SOLUSTIQ-DEV/steady) for routines that wait days
for an approval.
