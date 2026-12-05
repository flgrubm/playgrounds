---
audience: sites
kind: feature
---

With `createPlayground({ lsp: "session" })` (or `configure({ lsp: "session" })`) the model keeps the document on the language server itself, and answers `complete`, `signatureHelp`, `definition`, `references`, `highlights`, `foldingRanges`, `codeActions`, `format`, `rename` and `diagnosticsSettled` with no editor; `capabilities` says which the server offers. `hover` and `inlayHints` keep their names. The editor's library client stays the default for now.
