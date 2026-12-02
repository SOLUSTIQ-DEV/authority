# Contributing to Authority

Thank you for helping. Bug reports, documentation fixes and focused pull requests are all welcome.
By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Bugs**: open an issue. A failing test against `memoryStore()` is the fastest way to a fix.
- **Features**: open an issue first so we can agree on the shape. The library stays small on purpose:
  it decides and records; it does not run workflows, render queues or talk to models.
- **Security problems**: do not open an issue. Follow [SECURITY.md](SECURITY.md).

## Development

Requirements: Node 20 or newer, pnpm, and Docker for the Postgres tests.

```sh
pnpm install
pnpm typecheck
pnpm lint
pnpm test                      # unit, contract on the in-memory store, static checks
pnpm build                     # ESM + CJS + type definitions in dist/
sh scripts/test-db.sh          # starts postgres:16 and prints AUTHORITY_TEST_DATABASE_URL
AUTHORITY_TEST_DATABASE_URL=... pnpm test   # adds the Postgres contract and the append-only check
```

## Rules of the code

- Every value in SQL is a bound parameter; identifiers are constants. A static test checks it.
- Every statement filters on the tenant.
- `check` never throws: a store failure is a failed decision and a message to the model.
- No em dashes in docs or messages.
