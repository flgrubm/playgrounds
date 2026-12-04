# AGENTS.md

Instructions for coding agents working in this repository. People start with `README.md`.

<!-- Maintainers: keep under 200 lines (Claude Code's guidance, code.claude.com/docs/en/memory,
checked 2026-11-30). Area conventions go in .claude/rules/, procedures in .claude/skills/.
Block comments like this one are stripped before an agent sees the file. -->

## What this is

**code-playgrounds** is in-browser code playgrounds as a framework. A **language package** (a manifest, a TextMate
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
- Done: every language in README's table, each as `languages/<id>` and
  `modules/languages/<id>.nix`, with its decision: OCaml D22 (several engines and steps D62),
  Koka D23, Effekt D24, OxCaml D25, Haskell D26, JavaScript and TypeScript D27, Python D28,
  Rocq D29, Agda D30, Rust D31 (check only), SQL D42, Prolog D43, Gleam D44, Lua D45,
  Standard ML D46, Typst D47, Scheme D48. Not built: Lean (D21: every browser build needs
  threads).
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
- Done: the built directory and serving (D68): `index.json` 2, `blobs/<sha256>.<ext>`, frames by
  policy (a `plain` one added), no base in the build, `headers.json`, `playgrounds headers`,
  `serve` and `verify`, `packages/serve`, `lib.checkSite`, `checks.playgrounds-site`, the Astro
  integration's hydration hash and post-build verification, `docs/hosts.md`.
- Done: the repository's own site (`site/`, `packages.site`, D36), not deployed.
- Done: the element's API for a host with a shared document: change, item and state events,
  remote changes, seeded outputs; precompressed files; merging engine arguments (D38).
- Done: outputs linked to the document (mappings, sources, node ranges), graph edges kept in
  view and self-loops drawn, SVG items in the page's colours (D39).
- Done: outputs as panes a site places and styles (`<code-playground-output>`, `tabs`,
  `<PlaygroundOutput>`, D40).
- Done: outputs computed at build time (`precompute`), diagnostics and node links both ways,
  element methods (`reset`, `shareLink`, `output(id)`), graphs downloadable as SVG (D41).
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
- Done: the pure-data layer in `packages/protocol` (items, snapshots and their validators, Markdown,
  ANSI, `composeDocument`), the kit's and the exercises' additions (`mode = "gaps"`), the
  `playgrounds` command, and OCaml's and OxCaml's `document.terminator` (D67, first part).
- Done, the Nix side of the next API: the languages' and development inputs in a partition
  with a lock of its own, one `engines.<id> pkgs { id; name; aliases; libraries; sources; … }`
  for every language, `lib.renamePackage`, `lib.mkLanguageModule`, `lib.checkFlakeModule`,
  `lib.npmOverrides`, `lib.mkNodeModules`, `packages.playwright-browsers`, local sources for
  OCaml, Koka, Effekt and Haskell, no import from derivation in Gleam or ty, a Haskell stanza
  cutter that reads cabal files, Haskell's pack split by compiler and packages, Koka's
  `onReject` (D70).
- Done, first part of engines on a remote the site operates (D71): `workers[].remote`, the
  wire (`packages/protocol/remote.ts`, `docs/protocol.md` §8), `stdioEndpoint()`, `playgrounds
  worker world`, `playgrounds engines`, the kit's `--remote` and `--engines`, and
  `packages/remote`, the supervisor (AGPL-3.0-or-later) with its `unsafeProcess` sandbox on
  loopback. Echo and OCaml pass the kit hosted. Not built: the page's side (S2), native
  engines (S4).
- Done: the jail (S3, D71): bubblewrap, a cgroup per jail, a seccomp filter and every limit;
  `nixosModules.default` (`services.playgrounds-remote`, engines from any flake),
  `docs/remote.md`, and `checks.remote-vm` (needs `kvm`), which refuses every escape through nginx
  on the echo fixture and a hostile test package.
- Done, the front end of the API overhaul (D69): a framework-free `Playground` model
  (`code-playgrounds/core`) with snapshots and staleness by document hash; three elements
  (`<code-playground>`, `-output`, `-items`) as shells that load their code with the first
  instance (`define.js`, `code-playgrounds/element`, `/highlight`, `/items`); a catalog apart from
  the engines; design tokens generated from one list, `light-dark()` and hues
  (`docs/styling.md`); Solid on the model; `code-playgrounds/testing`; the reference
  `docs/elements.md` and a Custom Elements Manifest; `checks.element-size`, `checks.npm`;
  one release of the old names. Not done: workers by role, lazy files and queries without a
  view (D69 lists them).
- Next: the split into two repositories (D72), then the page's side of the remote (S2).

## Hard rules

1. **Jujutsu, never a git write.** Commit with `jj commit -m "area: Subject" PATHS…`, one
   theme per commit. Never `jj new -m`. A machine-wide hook signs commits.
2. **Never push, move a bookmark, publish or deploy** unless the author asks in this
   session. The remote is `git@github.com:playgroundkit/code-playgrounds.git`.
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
7. **Licence: GPL-3.0-or-later,** except `packages/remote`, which is
   **AGPL-3.0-or-later** (its own `LICENSE`, an SPDX header in each file; a network service owes
   its source to its users). The wire, `stdioEndpoint()`, the token signer and the ready-made
   workers stay GPL, so a client or another remote owes nothing to it. Keep it out of the
   `code-playgrounds` npm package. A new dependency or vendored file must be compatible:
   MIT, BSD, Apache-2.0, LGPL, GPL-3.0, EUPL-1.2 (its appendix lists GPL-3.0), MPL-2.0, and
   permissive ones like them (ISC, Zlib, 0BSD, BSL-1.0, Unicode-3.0, CC0-1.0, Unlicense); for
   fonts also OFL-1.1, for data also the W3C Document licence (the author, 2026-12-02). EPL,
   GPL-2.0-only and any other: ask first.

## Writing

All text, for people and for agents, follows `.claude/rules/writing.md`: concise, plain,
self-contained, no narration, ordered for the reader.

**Every doc stays current** (the author's standing instruction, 2026-12-04). A change fixes
each text it makes wrong in the same commit: README, `docs/`, comments, module headers, this
file, rules, skills. Search for what changed (`rg <name>`) rather than recalling where it is
listed; `.claude/rules/writing.md` lists the texts that repeat a list. After a feature, and
before a release, read the docs it touches against the code. `checks.docs` catches a
language missing from README or the guide.

## Layout

| Path | What |
|---|---|
| `flake.nix`, `modules/` | the Nix flake, one concern per module (dendritic). The files directly in `modules/` need only nixpkgs and flake-parts (`lib`, `flakeModules.default`, the frame, the element, the npm package); `modules/languages/` (each language package and its engine) and `modules/dev/` (dev shell, formatter, checks) are the partition `full` |
| `nix/inputs/` | the partition's inputs (`flake.nix`) and their lock; everything but nixpkgs and flake-parts (D70) |
| `packages/protocol/` | the manifest, JSON-RPC and `playground/*`: types and validators; the pure-data layer (items, snapshots, Markdown, ANSI, `composeDocument`) |
| `packages/core/` | the framework-free host: engine, frame host, client, router, editor, highlighting, registry |
| `packages/frame/` | the sandbox frame and the worker's world |
| `packages/solid/` | the Solid front end: `createPlayground()`, `<Playground>`, item components, `playground.css` |
| `packages/element/` | the three custom elements as shells (`specs.ts`, `shell.ts`) and their implementations, `api.ts` (the documented API: `docs/elements.md`, `custom-elements.json`), the entries and their size budget |
| `packages/testing/` | `code-playgrounds/testing`: a test server for a built directory and a handle on a playground, for browser tests from any project |
| `packages/worker/` | `serve()` and `stdioEndpoint()`, for workers written in TypeScript |
| `packages/remote/` | the remote's supervisor: the wire on Node with `ws`, admission, limits, the jail (`bubblewrap.ts`, `cgroup.ts`, `jail/seccomp-gen.c`), `unsafeProcess`; `vm/` is the VM check's own tools. AGPL-3.0-or-later (D71) |
| `packages/build/` | `assemble` (a package's manifest), `site` (a playgrounds directory), `verify` (a built site), `npm` (the npm package), `precompute`, `engines` (an engines directory), `cli` (the `playgrounds` command) |
| `packages/headers/` | headers as data (`headers.json`), rendered for `_headers`, nginx and Caddy |
| `packages/serve/` | `serveDirectory`: a built directory served with its headers (D68) |
| `packages/conformance/` | the conformance kit and its echo fixture; `world-host` (`worker world`) and `remote-host` (a worker through a remote) |
| `languages/<id>/` | one language package's sources: workers, grammar source, examples, checks; `languages/logic/` holds the five logic packages |
| `modules/languages/` | each language's Nix module (`<id>.nix`), with helpers under `_<id>/` |
| `tests/` | the Playwright specs on the echo fixture and test packages, their harness page, and `consumer/` (an Astro site that installs the npm package); `tests/languages/` the specs of built-in languages |
| `schemas/` | JSON Schemas generated from `packages/protocol` |
| `docs/` | `plan.md`, `protocol.md`, `guide.md` (adding a language), `elements.md` and `styling.md` (generated), `migrating.md`, `hosts.md` (serving a built directory), `remote.md` (engines on a server), `logo/` (the marks) |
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
| `up` | update `flake.lock` and `nix/inputs/flake.lock` (`nix flake update --flake ./nix/inputs` moves the second alone) and commit both with jj |
| `nix fmt` | format everything (a hook formats each edited file) |
| `node packages/protocol/write-schemas.ts` | regenerate `schemas/` after a protocol change |
| `playgrounds check <dir>` | check a built language package (also `exercises`, `precompute`, `compose`, `engines`, `worker world`, `headers`, `verify`, `serve`: `packages/build/cli.ts`); `--engines <dir>` or `--remote <url>` runs it through a remote |
| `playgrounds serve [<dir>] --engines <dir> --sandbox bubblewrap\|unsafe-process` | the built directory with its headers and a remote's engines on one port, or the remote alone with no `<dir>` (`--origin`, `--listen`, `--seccomp`, `--limits-file`; it prints its ticket secret once; only `unsafe-process` is loopback-only). The engine server is AGPL and not in the npm package |
| `node packages/remote/cli.ts <engines-dir> --unsafe-process` | the same remote on its own, for harnesses |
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
