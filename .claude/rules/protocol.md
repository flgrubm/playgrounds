---
paths:
  - "packages/protocol/**"
  - "schemas/**"
  - "docs/protocol.md"
  - "packages/worker/**"
  - "packages/conformance/**"
---

# The language-package protocol

The protocol is the contract with every language package, including ones written in other
repositories. The author approved version 1 on 2026-11-30 (`docs/plan.md` D2–D4).

- **Additive changes are yours; breaking ones are the author's.** A new optional field,
  kind, probe or method within version 1: make it, and record it in `docs/plan.md`. Anything
  that breaks an existing package: ask first.
- **Three places, one change.** The types and validators (`packages/protocol`), the prose
  (`docs/protocol.md`) and the JSON Schemas (`schemas/`, regenerated with
  `node packages/protocol/write-schemas.ts`) change in the same commit.
- **Additive within version 1.** New optional fields, kinds or probes only. A host ignores
  what it does not know, so never make a new field required. Anything breaking is version 2
  (`docs/protocol.md` §7).
- **The kit follows the protocol.** A new rule gets a check in `packages/conformance/kit.ts`,
  and a failing case in `kit.test.ts`.
- **The echo fixture** (`packages/conformance/fixtures/echo`) is written by hand, without
  this repo's libraries, on purpose: it shows a worker in any language can conform. Keep it
  that way.
