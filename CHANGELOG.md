# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[semantic versioning](https://semver.org).

## [0.1.0] - 2026-12-02

First release.

### Added

- `createAuthority({ store, tenant, tools, rules, intents, unknown, confirmKey, isWrite, autonomy })`.
- Classification: rules first, then the registry (plain, two-step `confirmLevel`, dynamic `levelFor`), then the unknown level (B by default).
- Intent screen: C intents refuse every writing call; `STARTER_INTENTS` in English.
- `check`: allow A, park B (deduplicated by agent, tool and argument hash), refuse C; never throws.
- Approval queue: `actions.list`, `get`, `approve` (atomic claim, replay by your function, result or error stored, approver recorded), `reject`, `expire`.
- Decisions: append-only record of parked, refused, executed and failed calls; `decisions.record`, `decisions.recent`.
- Rules: `directoryRecipientRule`, `probationRule`, `fixedRule`, `refuseWhenRule`.
- Stores: `memoryStore`, `sqlStore` over `pg`, `postgres.js` or Neon; `migrate()` and `sql/authority.sql`.
- `runAcceptance`: the ten-refused, ten-parked harness.
