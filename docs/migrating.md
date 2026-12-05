# Migrating to the new elements

The old names below still work for one release. Each warns once in the console; remove it
before the next release.

| Before | Now |
|---|---|
| `outputs="…"` on `<paidia-playground>` | `tabs="…"` |
| `storage="browser"` | `storage="indexeddb"` |
| `id="x"` as the share name | `share="x"` (`id` is an ordinary id) |
| `el.seed(output, items)` | `el.seed(snapshot)`, a snapshot from `output(id)` or a build |
| `el.run(output, args)` | `el.run(output, { args })` |

Removed without a replacement of the same name:

| Before | Now |
|---|---|
| `<script src=".../element/code-playground.js">`, the one file with every entry's exports | `.../element/define.js` registers the elements; import from `index.js`, `highlight.js` or `items.js` beside it |
| `playground-ready` event | `state.editor === "ready"` (the `playground-state` event, or `playground(page).ready()` in tests) |
| `data-status`, `data-output` on the host | the same attributes on the pane inside the shadow root; CSS states `:state(running)`, `:state(stale)`, … on the host |
| `el.items()`, `el.status()`, `el.declaredOutputs()` | `el.output(id)` (a snapshot with `items` and `status`), `el.outputs` |
| `run` event detail `trigger: "user"` | `by` and `trigger` of the run |
| the former blue-and-GitHub colours | the default look changed (D76): transparent frame, hairlines mixed from the text colour, calmer syntax colours, quiet buttons. Keywords, strings and the like use other hues now (`--pg-red` is errors and deletions only). To keep a former colour, set its token (`--pg-accent: #0969da`, `--pg-token-keyword: #cf222e`, `--pg-bg: #fff`, `--pg-code-bg: #f6f8fa`, `--pg-border: #d0d7de`); [styling.md](styling.md) lists them all |
| `data-theme` on an ancestor | `color-scheme` (`light dark` follows the system); see [styling.md](styling.md) |
| `import … from "code-playgrounds/protocol"` and `"code-playgrounds/worker"` | `@code-playgrounds/protocol` and `@code-playgrounds/worker` (D82; the old names re-export them for the release-candidate series; add the packages to the project's `package.json`) |
| `packages.npm-workers`, `lib.npmWorkersOverrides` | `lib.npmWorkerOverrides` (the scoped packages alone); the old pair stays until the languages have moved |
| a deep import of `code-playgrounds/element/…` files | `code-playgrounds/element`, `/element/define`; the files are in `cdn/element/` now |
| `playgrounds/core/*` imports | `code-playgrounds/core`, `code-playgrounds/element`, `code-playgrounds/highlight`, `code-playgrounds/items` |
| imports from `playgrounds/*` (the npm package's former name) | `code-playgrounds/*`; the `playgrounds` command keeps its name |
| graph SVG in item events | `graphSvg(item)` from `code-playgrounds/items` |
| `remarkPlaygrounds`, `satteriPlaygrounds`, `copyInto`, `joinBase` from `code-playgrounds/astro` | `remarkPlaygrounds` from `code-playgrounds/remark` (the integration adds it itself); `copyInto` and `joinBase` are in `code-playgrounds/build`'s source (`build/copy-site.ts`), not exported; Sätteri's plugin is the integration's alone |
| `RemarkOptions`, `playgroundHtml`, `partOf`, `PartsByLanguage` of the Astro plugin | `MarkdownOptions` (`code-playgrounds/remark`); `renderStatic` from `code-playgrounds/static` writes the element |
| a fence's `label="…"` with its spaces and a trailing space kept | the value is trimmed and cleaned like every fence attribute (docs/fences.md) |

The import rewrite, in a project's root:

```sh
sed -i -e 's#"code-playgrounds/protocol#"@code-playgrounds/protocol#' \
  -e 's#"code-playgrounds/worker#"@code-playgrounds/worker#' $(rg -l 'code-playgrounds/(protocol|worker)')
```

What a page does before the element's code has loaded is unchanged in kind: attributes and
properties work at once, `run()` and the like return a promise that waits, and `mark()`,
`seed()` and `stop()` run when the code arrives. [elements.md](elements.md) lists every member.

## The languages moved to their own repository

Every ready-made language, `packages.site` and the demo site are in
[`playgroundkit/languages`](https://github.com/playgroundkit/languages). This repository is the
framework and holds no real language. A flake that used a language from here changes its input:

| Before | Now |
|---|---|
| `inputs.playgrounds.url = "github:playgroundkit/code-playgrounds"`, used for its languages | `github:playgroundkit/languages`, whose `flakeModules.default` imports the framework's module and fills its registry; the framework is its input `code-playgrounds` |
| `packages.<lang>` (`.#ocaml`, `.#haskell`, …) | the same names in `languages` |
| `engines.<id>` (`inputs.playgrounds.engines.ocaml pkgs { … }`) | `inputs.languages.engines.<id>`, with the same arguments |
| `lib.ocamlCheck`, `lib.mk<Lang>Engine` (`mkOcamlEngine`, …) | the same names on `languages`' `lib`; `mk<Lang>Engine` is `engines.<lang>` and still works for one release |
| the flake module's built-in engines, `playgrounds.languages.<id>.enable` of a language | the same option, once `languages`' module is imported; with only this repository's module, `playgrounds.engines` is empty and a language needs `package` or an engine registered there |
| `packages.site` (the repository's site) | `packages.site` in `languages` |

A site that only makes a language (`lib.mkLanguage`, `lib.checkLanguage`) or builds the
directory from packages (`lib.mkPlaygrounds`) needs no change. A language's checks that drive
the engine import `code-playgrounds/conformance`.

## The next API (D78)

Every name above and below keeps working unless a row says otherwise. Each work package adds
its rows here as it lands: a `sed` line a site or a language can run.

| Before | Now | `sed` |
|---|---|---|
| `sanitize` imported from `core/lsp.ts` (internal; the library client module) | `core/sanitize.ts`, so the session does not load the client; no alias is left | none: change the import path by hand |
| `assemble` stores a file over 25 MiB as parts of 24 MiB | a file over 16 MiB, as parts of at most 16 MiB; `--part-bytes <size>` or `mkLanguage { partBytes }` says another size, so a package with a file between 16 and 25 MiB gets a new manifest | |
