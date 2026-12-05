---
audience: languages
kind: feature
---

Packages can declare `takes` (stdin, argv), `options` and `follow` on an output, and `project` and `l10n` in the manifest. Both sides may list `features` at `initialize`, and the host sends LSP's `locale`. All are optional: a package or host that uses none works as before. A protocol change rebuilds every language package; see `docs/protocol.md` §7.1.
