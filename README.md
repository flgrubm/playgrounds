# playgrounds

Code playgrounds that run in the reader's browser: an editor with language-server support,
a Run button, and outputs such as the program's output, an intermediate form, a tree or a
graph. Any language can plug in through one interface. OCaml, OxCaml, Koka, Effekt and
Haskell are built on it.

**Status:** early. The protocol and its conformance kit exist; the editor, the sandbox frame
and the languages are being built (`docs/plan.md` §6). Nothing is usable on a page yet.

## How it works

- **Language packages.** A language is a directory: a manifest, a TextMate grammar, and one
  or more workers (WebAssembly, with a JavaScript fallback). Workers speak the Language
  Server Protocol for the editor, and a few `playground/*` methods for running code.
- **Sandboxed.** Code runs in a Web Worker inside an `<iframe sandbox="allow-scripts">`: an
  opaque origin, no network, no storage. It runs only when the reader presses Run.
- **Nothing large loads early.** Highlighting works at once. The engine downloads when the
  reader activates a playground, on a button that says how much.
- **One engine per language per page,** shared by every playground on it.
- **Any site.** A `<code-playground>` element for any page; Solid components for Solid sites;
  an Astro integration; response headers for Cloudflare, Netlify, nginx and Caddy.

## Languages

| Language | Runs on | Editor |
|---|---|---|
| OCaml | wasm_of_ocaml toplevel (js_of_ocaml fallback) | Merlin |
| OxCaml | js_of_ocaml toplevel | Merlin |
| Koka | Koka's compiler on GHC's WebAssembly backend | Koka's language server |
| Effekt | Effekt's compiler (Scala.js) | Effekt's language server |
| Haskell | GHC on its WebAssembly backend | diagnostics and types from GHC |

All planned; none is built here yet.

## Adding a language

Read `docs/protocol.md`. A package needs a grammar, a worker that answers `initialize` and
`playground/produce`, and a manifest. Check it with the conformance kit:

```bash
node packages/conformance/cli.ts path/to/package
```

## Development

Needs Nix with flakes. `direnv allow` (or `nix develop`) enters the dev shell; `menu` lists
the commands.

```bash
tests        # unit tests
lint         # Biome and TypeScript
check        # every check, the gate before a commit
```

Version control is Jujutsu. `docs/plan.md` records the architecture and its decisions;
`AGENTS.md` is for coding agents.

## Licence

GPL-3.0-or-later. See `LICENSE`.
