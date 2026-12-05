---
audience: sites
kind: feature
---
A page with no build adds one script from a CDN that mirrors npm, pinned by its hash (`code-playgrounds/embed`; `defineFrom()` of `code-playgrounds/loader` is the same loader): every module, the sandbox frame and the language's index are checked by hash. `configure({ frames })` chooses an inline sandbox frame or copied frame documents; `playgrounds headers --cdn` prints the policy lines and `playgrounds frames` copies the documents.
