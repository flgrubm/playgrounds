---
paths:
  - "packages/**"
  - "languages/**"
  - "tests/**"
  - "*.ts"
---

# TypeScript

- **Strict, erasable TypeScript.** `tsconfig.json` sets `strict`, `exactOptionalPropertyTypes`,
  `noUncheckedIndexedAccess` and `erasableSyntaxOnly`: no enums, namespaces or parameter
  properties. Node runs the files directly (type stripping), so imports name the `.ts` file.
- **No framework in `packages/protocol`, `core`, `frame`, `worker`, `conformance`, `build`.**
  Solid lives only in `packages/solid` and `packages/element`. React never.
- **Untrusted data is validated before use** with `packages/protocol/schema.ts`: every
  message from a frame or worker, every output item, every manifest. Never zod (it probes
  `new Function`, which the CSP reports).
- **No language name in the core, frame or UI** (`docs/plan.md` D1). Languages are packages.
- **Tests sit beside the code** as `*.test.ts` (Vitest, fast-check for properties). A
  protocol change gets a test of what it accepts and what it refuses.
- **Few dependencies.** Each new npm package is a decision: say why in the commit, and keep
  `.npmrc`'s 14-day age gate. Nix installs `node_modules`; `npm install`
  only updates the lock.
- **Before committing:** `tests`, `lint` (Biome, then `tsc`), and `check` for the full gate.
