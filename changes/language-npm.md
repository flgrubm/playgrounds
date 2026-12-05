---
audience: languages
kind: feature
---
`lib.mkLanguageNpm` makes a language's built package an npm package (`cdn/` is a one-package built directory), which `playgrounds site` takes beside directories, and which a CDN serves. `assemble --part-bytes` (and `mkLanguage`'s `partBytes`) sets the size at which a file is stored as parts, 16 MiB by default (it was 24 MiB parts over 25 MiB): a package with a file between 16 and 25 MiB gets a new manifest.
