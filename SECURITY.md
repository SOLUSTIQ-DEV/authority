# Security policy

## Reporting a vulnerability

Please report security problems privately to **security@solustiq.com**. Do not open a public
issue, pull request or discussion for a suspected vulnerability.

Include what you can of: the affected version, a description of the problem and its impact, steps
or code to reproduce it, and any suggested fix. You may encrypt the report; ask for a key in a
first, content-free message.

## What happens next

| Step | Within |
| --- | --- |
| Acknowledgement of your report | 3 business days |
| First assessment (confirmed or not, severity) | 10 business days |
| Fix released for a confirmed high or critical issue | 30 days |
| Fix released for a confirmed moderate or low issue | 90 days |

We keep you informed while we work on it, credit you in the release notes unless you prefer
otherwise, and publish an advisory once a fixed version is available.

## Supported versions

| Version | Security fixes |
| --- | --- |
| 0.1.x (latest minor) | Yes |
| Older | No: upgrade to the latest minor |

## Scope

In scope: the published `@solustiq/authority` package (its runtime code, its SQL and its build).
The threat model and the controls are in [docs/security.md](docs/security.md): levels decided in
code, unknown tools park, intents refuse writes, atomic approval claims, tenant isolation in every
statement, parameterised SQL, an append-only decision record, no network surface.
