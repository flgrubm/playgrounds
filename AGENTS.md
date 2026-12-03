# AGENTS.md

Instructions for coding agents working in this repository. People start with `README.md`.

<!-- Maintainers: keep under 200 lines (Claude Code's guidance, code.claude.com/docs/en/memory,
checked 2026-11-30). Area conventions go in .claude/rules/, procedures in .claude/skills/.
Block comments like this one are stripped before an agent sees the file. -->

## What this is

In-browser code playgrounds as a framework. A **language package** (a manifest, a TextMate
grammar, and workers speaking LSP plus `playground/*` methods) runs in a sandboxed frame on
the reader's page. Built on it: OCaml, OxCaml, Koka, Effekt and Haskell (GHC), then
JavaScript, TypeScript, Python, Lua, Prolog, Scheme, Rocq, Agda, Rust, Gleam, SQL, Standard
ML and Typst (`docs/plan.md` D21, D42–D48), and deduxit's logics (D37). For any static site or app,
with or without a framework; Solid and Astro get integrations of their own.

- `docs/plan.md`: the architecture and every decision (D1, D2, …; numbers are stable). Read
  it before changing anything structural.
- `docs/protocol.md`: the package protocol, for implementers.
- The security baseline binds: a strict CSP sent as a header, no `style` attributes,
  inline scripts only by hash, never `'unsafe-eval'` or `'wasm-unsafe-eval'` in a page's
  policy (only in the sandbox frame's own).

## Status

- Done: plan; flake; `packages/protocol`, `worker`, `core` (client, router, probes, frame
  host, engine, highlighting, editor, LSP glue, registry, items, ANSI), `frame`, `build`,
  `conformance`, `headers`, `solid` (`createPlayground`, `<Playground>`, item components),
  `element` (`<code-playground>`); `lib.mkPlaygrounds`, `flakeModules.default`,
  `packages.playgrounds`; browser tests of the sandbox, the editor and the element in
  Chromium, Firefox and WebKit.
- Done: the OCaml package (`languages/ocaml`, `modules/languages/ocaml.nix`, D22): a
  wasm_of_ocaml toplevel with a js_of_ocaml fallback, Merlin, Check and QCheck;
  `lib.mkOcamlEngine` (several engines on a site, D62); its Node checks and `tests/ocaml.spec.ts`;
  a time limit per phrase and per check, inlay hints, the reader's first line (D62).
- Done: the Koka package (`languages/koka`, `modules/languages/koka.nix`, D23): compiler and
  reactor language server, built by GHC's WebAssembly backend; run, diagnostics, hover and
  completion in all three browsers.
- Done: the JavaScript and TypeScript packages (`languages/typescript`,
  `modules/languages/typescript.nix`, D27): TypeScript's language service and `transpileModule`
  in two classic workers; run, diagnostics, hover and completion in all three browsers.
- Done: the Effekt package (`languages/effekt`, `modules/languages/effekt.nix`, D24): Effekt's
  Scala.js compiler and language server in two classic workers; run, diagnostics, hover and
  completion in all three browsers.
- Done: the OxCaml package (`languages/oxcaml`, `modules/languages/oxcaml.nix`, D25): the
  OCaml package's sources built by OxCaml's compiler, js_of_ocaml and Merlin from opam, with
  modes in the grammar and in hover.
- Done: the Rocq package (`languages/rocq`, `modules/languages/rocq.nix`, D29): coq-lsp's
  WebAssembly worker with Stdlib behind one adapter worker; run, goals, diagnostics and hover.
- Done: the Haskell package (`languages/haskell`, `modules/languages/haskell.nix`, D26): GHC 9.14
  as WebAssembly from ghc-wasm-meta's toolchain, with Hackage packages (`mkHaskellEngine pkgs {
  packages }`, Template Haskell included); run, diagnostics, hover and completion.
- Done: the Agda package (`languages/agda`, `modules/languages/agda.nix`, D30): Agda 2.8.0 as
  WebAssembly, one run per request; check, goals, normalise, diagnostics and hover.
- Done: the Python package (`languages/python`, `modules/languages/python.nix`, D28): Pyodide
  for running, ty built to WebAssembly for the editor; all three browsers.
- Done: the Lua package (`languages/lua`, `modules/languages/lua.nix`, D45): Lua 5.5 built to
  WebAssembly by Emscripten with no glue; run, bytecode listing, Lua's own parser for
  diagnostics, hover and completion of the standard library; all three browsers.
- Done: the Prolog package (`languages/prolog`, `modules/languages/prolog.nix`, D43):
  SWI-Prolog 10 as WebAssembly (swipl-wasm), a fresh instance per request; queries answered
  as tables, a proof tree, diagnostics, hover and completion; all three browsers.
- Done: the Rust package (`languages/rust`, `modules/languages/rust.nix`, D31): rust-analyzer
  as WebAssembly, check only; diagnostics, hover, completion, macro expansion.
- Done: the Typst package (`languages/typst`, `modules/languages/typst.nix`, D47): Typst's
  compiler as WebAssembly; pages as SVG, diagnostics, hover and completion from `typst-ide`,
  an outline; formulas in STIX Two Math. Fonts are a parameter of `mkTypstEngine`.
- Done: the Scheme package (`languages/scheme`, `modules/languages/scheme.nix`, D48): Chibi-Scheme
  0.12 as WebAssembly (R7RS-small) behind a Scheme driver; run, expand, diagnostics, hover and
  completion; all three browsers.
- Not built: Lean (D21: every browser build needs threads).
- Done: the SQL package (`languages/sql`, `modules/languages/sql.nix`, D42): SQLite as WebAssembly
  from sql.js; run (a table per query), schema, SQLite's own diagnostics, hover and completion
  from the script's schema; all three browsers.
- Done: the Standard ML package (`languages/sml`, `modules/languages/sml.nix`, D46): SOSML
  (JavaScript) in two classic workers; run with each declaration's bindings, types, diagnostics,
  hover and completion.
- Done: the Gleam package (`languages/gleam`, `modules/languages/gleam.nix`, D44): Gleam's own
  compiler as WebAssembly with `gleam_stdlib`; run, the generated JavaScript and Erlang,
  diagnostics, hover and completion.
- Done: the Rust template (`templates/rust`, `modules/languages/lambda-template-rust.nix`): the
  λ-calculus in Rust, built to WebAssembly. The templates' packages are `lambda-template` and
  `lambda-template-rust`; neither is in `packages.playgrounds` or on the site.
- Done: Vim's key bindings (D33), narrow screens and touch (D34), the npm package for a
  site's own build, tested on an Astro site with Solid (`packages.npm`, `tests/consumer`,
  D35).
- Done: the logic packages (`languages/logic`, `modules/languages/logic.nix`, D37): deduxit's
  ordinary, linear and modal logic, λ-terms and calculi given as rule files, as `logic`,
  `linear-logic`, `modal-logic`, `lambda` and `calculus`, from one build of its WebAssembly
  module (the flake input `deduxit`, EUPL-1.2); a default fragment from Nix and a `% fragment:`
  pragma per cell; proofs as trees, step by step through `playground/action`, countermodels.
- Done: the repository's own site (`site/`, `packages.site`, D36), not deployed.
- Done: the element's API for a host with a shared document: change, item and state events,
  remote changes, seeded outputs; precompressed files; merging engine arguments (D38).
- Done: outputs linked to the document (mappings, sources, node ranges), graph edges kept in
  view and self-loops drawn, SVG items in the page's colours (D39).
- Done: outputs as panes a site places and styles (`<code-playground-output>`, `outputs`,
  `<PlaygroundOutput>`, D40).
- Done: outputs computed at build time (`precompute`), diagnostics and node links both ways,
  element methods (`reset`, `shareLink`, `items`, `status`), graphs downloadable as SVG (D41).
- Done: a setup and a prelude before the reader's code, seen by the language server, folded
  and read-only in the editor, out of the code a page reads (D49).
- Done: a watchdog that restarts workers which leave an editor request unanswered (D50), and
  hash checks for the grammar and renderer modules (D51).
- Done: outputs that link to each other, marks the page keeps (`mark`), the `playground-link`
  event, and parameters for a run (`args`, D52).
- Done: renderers of a package's own that link ranges and hear what is linked and marked
  (D53).
- Done: `activate()` on the element, the language server without a run (D54).
- Done: Solid 2 for the Solid front end, the element and the consuming site, written to its idioms (D55).
- Done: Run fills every output that runs on Run; the logics' verdict, proof and countermodel
  in panes of their own (D56).
- Done, for a learning site moving its cells and exercises here: a time limit per step
  (`playground/progress`, D57); Haskell local packages, a Compile output, the native GHC
  (D58); Koka's fip warnings, a Compile output, wrong JavaScript refused (D59); a harness for
  a site's cells and exercises, Check as a findlib package (D60); no Tab trap, screen
  readers, inlay hints, a start on the first edit, localStorage (D61); several OCaml engines,
  lines from the reader's code, Merlin's inlay hints (D62); scopes, and engines that end
  (D63).
- Done: change outputs answer `error` when the text cannot give them, checked by the kit
  (SQL's schema and Typst's outline fixed); no Run output is cheap enough to rerun while
  typing beyond Typst's (D64).
- Done, for a chat: the editor alone (`chrome="none"`), its geometry as tokens,
  `highlight()`, `<code-playground-items>`, `itemsToMarkdown()`, `el.stop()` (D65); the
  language server's answers without a visible editor, `highlightRanges()`, typing and focus
  from the host, tooltip tokens (D66).
- Next: nothing planned; fix-ups as consuming sites report them.

## Hard rules

1. **Jujutsu, never a git write.** Commit with `jj commit -m "area: Subject" PATHS…`, one
   theme per commit. Never `jj new -m`. A machine-wide hook signs commits.
2. **Never push, move a bookmark, publish or deploy** unless the author asks in this
   session. The remote is `git@github.com:flgrubm/playgrounds.git`.
3. **This repository is public.** A tracked file or commit message may name the author's
   other projects only if they are public repositories meant for anyone to use (as a flake
   input, say); never their sites, private projects, people, a local path, or a particular
   conversation. Standing decisions are stated in their own terms. Notes for the projects
   that use this one go in `private/` (git-ignored). Change nothing outside this repository.
4. **Work through the plan without asking** (the author, 2026-11-30). Take its next step
   and any fix-up as soon as it is ready. Choose the best current, idiomatic solution;
   research when unsure; record each decision in `docs/plan.md` with its date and reason.
   Ask only before reversing a decision the author made, or an outward action they have
   not asked for in the session.
5. **Containment is not negotiable:** never `allow-same-origin` beside `allow-scripts`, no
   network from a frame or worker, nothing runs without the reader's action
   (`.claude/rules/sandbox.md`).
6. **No language name in the core, frame or UI** (D1).
7. **Licence: GPL-3.0-or-later.** A new dependency or vendored file must be compatible:
   MIT, BSD, Apache-2.0, LGPL, GPL-3.0, EUPL-1.2 (its appendix lists GPL-3.0), MPL-2.0, and
   permissive ones like them (ISC, Zlib, 0BSD, BSL-1.0, Unicode-3.0, CC0-1.0, Unlicense); for
   fonts also OFL-1.1, for data also the W3C Document licence (the author, 2026-12-02). EPL,
   GPL-2.0-only and any other: ask first.

## Writing

All text, for people and for agents, follows `.claude/rules/writing.md`: concise, plain,
self-contained, no narration, ordered for the reader. Keep every text current: a change that
makes a doc, comment or instruction wrong fixes it in the same commit.

## Layout

| Path | What |
|---|---|
| `flake.nix`, `modules/` | the Nix flake, one concern per module (dendritic); `modules/languages/` builds each language package |
| `packages/protocol/` | the manifest, JSON-RPC and `playground/*`: types and validators |
| `packages/core/` | the framework-free host: engine, frame host, client, router, editor, highlighting, registry |
| `packages/frame/` | the sandbox frame and the worker's world |
| `packages/solid/` | the Solid front end: `createPlayground()`, `<Playground>`, item components, `playground.css` |
| `packages/element/` | `<code-playground>`, the Solid UI as a custom element |
| `packages/worker/` | `serve()`, for workers written in TypeScript |
| `packages/build/` | `assemble` (a package's manifest), `site` (a playgrounds directory), `npm` (the npm package) |
| `packages/headers/` | headers as data, rendered for `_headers`, nginx and Caddy |
| `packages/conformance/` | the conformance kit and its echo fixture |
| `languages/<id>/` | one language package's sources: workers, grammar source, examples, checks; `languages/logic/` holds the five logic packages |
| `modules/languages/` | each language's Nix module (`<id>.nix`), with helpers under `_<id>/` |
| `tests/` | the Playwright specs, their harness page, test packages, and `consumer/` (an Astro site that installs the npm package) |
| `schemas/` | JSON Schemas generated from `packages/protocol` |
| `docs/` | `plan.md`, `protocol.md`, `guide.md` (adding a language) |
| `site/` | the repository's own site, an Astro site on the npm package (D36) |
| `templates/typescript/`, `templates/rust/` | the λ-calculus: complete packages (`lambda-template`, `lambda-template-rust`), the templates for new languages |

## Commands

Run inside the dev shell (direnv loads it; otherwise `nix develop -c <cmd>`). `menu` lists
them.

| Command | Does |
|---|---|
| `tests [file]` | Vitest unit tests |
| `lint` | Biome lint, then `tsc --noEmit` |
| `check` | every flake check: the gate before a commit |
| `nix fmt` | format everything (a hook formats each edited file) |
| `node packages/protocol/write-schemas.ts` | regenerate `schemas/` after a protocol change |
| `node packages/conformance/cli.ts <dir>` | check a built language package |
| `e2e [file]` | Playwright in three browsers; builds the language packages and the consumer site first (`PLAYGROUND_PACKAGES`, `E2E_CONSUMER` skip that) |
| `nix build .#ocaml` | the built OCaml package (checks: `ocaml-conformance`, `ocaml-examples`, `ocaml-behaviour`) |
| `python3 .claude/hooks/test_hooks.py` | test this repo's agent hooks |

## Conventions

- TypeScript is strict and erasable; tests sit beside the code (`.claude/rules/typescript.md`).
- Validate untrusted data with `packages/protocol/schema.ts`, never zod.
- npm only updates `package-lock.json`; Nix installs `node_modules`. New packages must be
  at least 14 days old (`.npmrc`). Temporary exception, the author's of 2026-12-03: until
  2027-01-15, any version released before 2027 may be taken whatever its age (`before=` in
  the `.npmrc` files); versions released in 2027 keep the gate. On or after 2027-01-15, the
  `before=` lines, the dev shell's reminder and these notes go.
- Every Nix module opens with a header comment (`.claude/rules/nix.md`).
