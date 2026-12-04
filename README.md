<img src="docs/logo/code-playgrounds.svg" alt="" width="96" align="right">

# code-playgrounds

Code playgrounds that run in the reader's browser: an editor with language-server support,
a Run button, and outputs such as the program's output, an intermediate form, a tree or a
graph. Any language can plug in through one interface. OCaml, OxCaml, Koka, Effekt, Haskell
and others are built on it, and the logics of [deduxit](https://github.com/deduxit/deduxit)
(classical, intuitionistic, linear and modal logic, λ-terms, natural deduction).

**Status:** the protocol, the sandbox, the editor, the `<code-playground>` element and every
language below work, tested in Chromium, Firefox and WebKit (`docs/plan.md` §6).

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
  an Astro integration; response headers for Cloudflare, Netlify, nginx and Caddy
  (docs/hosts.md).

## Languages

| Language | Runs on | Editor | State |
|---|---|---|---|
| OCaml | wasm_of_ocaml toplevel (js_of_ocaml fallback), with Check and QCheck | Merlin | built (`nix build .#ocaml`: toplevel 1.9 MB (1.0 MB for the fallback) and Merlin 3.0 MB, 4.9 MB in all, 4.0 MB for the fallback) |
| OxCaml | wasm_of_ocaml toplevel (js_of_ocaml fallback), from OxCaml's opam repository | Merlin, with modes | built (`nix build .#oxcaml`: 6.7 MB, 5.4 MB for the fallback) |
| Koka | Koka 3.3.0 (`dev` commit `2d0d6f4`; the compiler on GHC's WebAssembly backend, run as JavaScript; a `compile` output with the compiler's own messages; `fip`/`fbip` warnings; Run refuses programs the JavaScript backend miscompiles, D59) | Koka's language server, rebuilt to need no SharedArrayBuffer | built (`nix build .#koka`: 5.6 MB) |
| JavaScript, TypeScript | TypeScript 6.0.3's `transpileModule`, then the program imported from a `blob:` URL | TypeScript's language service | built (`nix build .#typescript`, `.#javascript`: 1.2 MB each) |
| Effekt | Effekt's compiler (Scala.js) | Effekt's language server | built (`nix build .#effekt`: 0.5 MB) |
| Python | Pyodide 314.0.8 (CPython 3.14), the standard library | ty, Astral's type checker, built to WebAssembly | built (`nix build .#python`: 12 MB) |
| Lua | Lua 5.5 built to WebAssembly (Emscripten, standalone) | Lua's own parser for diagnostics; hover and completion of the standard library; bytecode listing | built (`nix build .#lua`: 0.14 MB) |
| Prolog | SWI-Prolog 10.1 on WebAssembly (swipl-wasm 8.3.1): every `?- Goal.` answered as a table, a proof tree on demand, clpfd and tabling | the same system loads the program: syntax errors, singletons, unknown procedures, hover and completion | built (`nix build .#prolog`: 1.8 MB) |
| Rust | none: check only (every browser rustc needs threads) | rust-analyzer built to WebAssembly, over the standard library's sources; a macro expanded at the cursor | built (`nix build .#rust`: 4.5 MB) |
| Standard ML | SOSML 1.6.11, an interpreter in JavaScript: each declaration's bindings as a toplevel prints them | SOSML's elaboration: errors, types on hover, completion of the Basis library and the program's names | built (`nix build .#sml`: 0.08 MB) |
| Gleam | Gleam 1.19.2's own compiler built to WebAssembly, to JavaScript, which runs with `gleam_stdlib` 1.3.0 | the compiler's errors and warnings with their places; hover with types and documentation; completion of a module's members; the generated JavaScript and Erlang | built (`nix build .#gleam`: 1.0 MB) |
| Typst | Typst 0.15.1's compiler, built to WebAssembly; each page as SVG | errors and warnings with ranges, hover and completion from Typst's IDE library, the headings as an outline | built (`nix build .#typst`: 7.5 MB, with fonts for text, code and formulas) |
| Rocq | coq-lsp 0.2.4's WebAssembly build (Rocq 9.1, Stdlib) | the same, with the goals at the cursor | built (`nix build .#rocq`: 39 MB) |
| Haskell | GHC 9.14 on its WebAssembly backend, in the bytecode interpreter | diagnostics, hover (types) and completion (names in scope, with types) from GHC; Hackage packages such as lens and optics, with Template Haskell, and local cabal packages; a Compile output with GHC's own messages | built (`nix build .#haskell`: 53 MB; 64 MB with lens and optics) |
| Agda | Agda 2.8.0 on GHC's WebAssembly backend, one run per request, with part of the standard library | goals, types and diagnostics from Agda itself | built (`nix build .#agda`: 29 MB) |
| SQL | SQLite 3.54.1 as WebAssembly (sql.js), a script run in a fresh in-memory database, each query's result a table | SQLite's own parser, with the schema the script builds for hover and completion | built (`nix build .#sql`: 0.33 MB) |
| Logic | deduxit's ordinary-logic suite (Rust, WebAssembly): classical, intuitionistic and minimal, propositional and first-order; proofs as trees and step by step, countermodels, truth tables, tableaux | deduxit's parse errors; hover and completion for connectives and fragments | built (`nix build .#logic`: 2.1 MB) |
| Linear logic | deduxit's linear suite: classical, intuitionistic, affine, Mix, cyclic, Lambek; proofs, proof nets, λ-terms | the same | built (`nix build .#linear-logic`: 2.1 MB) |
| Modal logic | deduxit's modal suite, K to S5: derivations and Kripke countermodels | the same | built (`nix build .#modal-logic`: 2.1 MB) |
| λ-calculus | deduxit's lambda suite: untyped, simply typed and System F terms, reduction, typing derivations, the terms of a type | deduxit's parse and type errors | built (`nix build .#lambda`: 2.1 MB) |
| Calculi | deduxit's calculi given as rule files: natural deduction as trees and Fitch proofs, LK, LJ, LM, LL | deduxit's parse errors | built (`nix build .#calculus`: 2.1 MB) |
| Scheme | Chibi-Scheme 0.12 (R7RS-small and its libraries) built to WebAssembly; a macro expanded at the cursor | read errors and unbound names without running the program, hover and completion for R7RS | built (`nix build .#scheme`: 0.6 MB) |

The OCaml package is built from `languages/ocaml` by `modules/languages/ocaml.nix`. Every
built-in language has an engine, `engines.<id> pkgs { … }`, that takes `id`, `name` and
`aliases` (the package under another name, which gives a site several engines of one language,
docs/guide.md §6) and, where the language has them, `libraries` and `sources`:
`engines.ocaml pkgs { libraries = [ … ]; sources = { mine = ./mine; }; }` adds findlib libraries
and a dune library of the site's own to its toplevel and to Merlin;
`engines.haskell pkgs { libraries = hs: [ hs.lens ]; sources = { mine = ./mine; }; }` adds Hackage
packages (at nixpkgs' versions) and local cabal packages to the Haskell package, whose native
compiler of the same version, with the page's flags and file name, is `passthru.native`;
`engines.koka pkgs { sources = { my = ./my; }; }` and `engines.effekt` add modules by name, a
file or a directory each. The logic packages take a default fragment
(`engines.logic pkgs { fragment = "intuitionistic"; }`, likewise `linear-logic`, `modal-logic`,
`lambda`, `calculus`), which a cell overrides with a line `% fragment: minimal` (docs/plan.md
D37). The old names, `lib.mkOcamlEngine` and the like, still work for one release.

Sizes are what a reader downloads from a host that compresses scripts, WebAssembly and JSON
(brotli); data files are gzip, stored that way (docs/plan.md D19).

## Using it on a site

In a flake built with flake-parts, import the module and choose languages:

```nix
{
  imports = [ inputs.playgrounds.flakeModules.default ];
  perSystem.playgrounds = {
    languages.ocaml.enable = true;
    # Another engine of the same language, with a library of the site's own:
    languages.ocaml-optics = {
      engine = "ocaml";
      aliases = [ "optics" ];
      libraries = [ config.packages.optics ];
    };
    # A language from another project:
    languages.my-language.package = inputs'.my-language.packages.default;
  };
}
```

`packages.playgrounds` is then a directory to serve under any path, and `checks.playgrounds`
checks it. It contains `index.json`, the files of every package as `blobs/<sha256>.<ext>`, the
sandbox frames (`frame/<policy>/`), the element and `headers.json`: the response headers as
data, which hold no base, so one build serves anywhere. The headers for a host come from the
`playgrounds` command, for where the directory is served:

```sh
playgrounds headers result --base /playgrounds/ --for cloudflare   # or netlify, nginx, caddy
playgrounds verify site --base /playgrounds/ --for cloudflare      # a built site, as the host serves it
playgrounds serve result --base /playgrounds/                      # the directory with its headers
```

Set `base` (and `host`) to have the directory carry `headers/` for that place, and set `site`
to a built site to get `checks.playgrounds-site`, which runs `verify` on it
(`lib.checkSite pkgs { site; base; host; }` without flake-parts). With `precompress = true`, each
file a host would compress gets a brotli `<file>.br`, and the nginx (with ngx_brotli) and Caddy
headers serve them. docs/hosts.md has each host's recipe. Your pages' CSP needs `frame-src
'self'` and `connect-src 'self'`. Without flake-parts, call
`inputs.playgrounds.lib.mkPlaygrounds pkgs { packages = [ … ]; }`.

The flake keeps a consumer's lock small: its own inputs are `nixpkgs` and `flake-parts`, so a
site that follows both locks one more node, `playgrounds`. The languages' inputs (OxCaml's opam
repositories, Rust's toolchains, GHC's WebAssembly backend, and so on) belong to a partition
with a lock of its own (`nix/inputs/`), which Nix reads only when a built-in language is
built, and which moves without touching the site's lock. A site that only makes a language
(`lib.mkLanguage`) or builds the directory from packages never reads it.

For a site's own npm build (an Astro site, say), `lib.npmOverrides pkgs` and
`lib.mkNodeModules pkgs { npmRoot = ./.; }` give `node_modules` that install this flake's npm
package (`packages.npm`) from the store, as `file:.playgrounds` in the site's lock
(docs/guide.md §6).

On a page:

```html
<script type="module" src="/playgrounds/element/define.js"></script>
<code-playground language="ocaml">
  let () = print_endline "Hello"
</code-playground>
```

`define.js` defines the three elements and loads each one's code with its first instance; an
element answers before then. Every attribute, property, method, event and state is in
[docs/elements.md](docs/elements.md), the look in [docs/styling.md](docs/styling.md).
`code-playgrounds/element` exports the classes without defining them, for a page with its own tag
names, and `code-playgrounds/core` is the model without any element (`createPlayground()`).

A page that draws its own controls and outputs (a chat, say) uses `chrome="none"`, the editor
alone, with `run()`, `stop()` and the events; `<code-playground-items for="p1" output="run">`
draws the items it keeps, buttons included; `itemsToMarkdown(items)` gives a readable copy.
`highlight(language, code)` from `code-playgrounds/highlight` colours static code as the editor does
(link `element/playground.css` and put it in a `.pg-code` element), and `--pg-line-height`,
`--pg-editor-padding-block`, `--pg-editor-padding-inline`, `--pg-editor-bg`,
`--pg-editor-border` and `--pg-editor-gutters` make the editor sit where a static block was
(docs/plan.md D65). `highlightRanges(language, code)` gives the same as ranges, for a page's
own editor. An element that is never shown still answers from its language server
(`el.diagnostics()`, `el.hover(position)`, `el.inlayHints()`, the `playground-diagnostics`
event); `el.insertText(text)` and `el.focus({ at: "end" })` type and focus as the reader
would, waiting for the editor (`state.editor` is `ready`); `--pg-tooltip-bg`, `-fg`, `-border`,
`-font` and `-radius` style its tooltips (D66).

Playgrounds of one language share an engine, which runs all their code and keeps what it
leaves: give playgrounds whose authors do not trust each other different `scope` attributes
(any string), and each scope gets an engine of its own (docs/plan.md D63). An engine ends 30 s
after its last playground leaves the page.

It fits any width down to 320 px and is sized for touch. Add `keymap="vim"` for Vim's key
bindings, `readonly`, `label` (the editor's accessible name), `start="edit"` or
`start="focus"` to start the language server on the reader's first edit or focus, not only on
Run, or `storage="indexeddb"` or `storage="local"` (localStorage) to keep the reader's edits
in this browser (`storage-key` names them; by default the page and the `share` name); `share`
also names the element in share links. Restyle it with `--pg-*` custom properties and
`::part()`; colours follow the page's `color-scheme` (docs/styling.md). In the editor, Escape then Tab
leaves it, and Ctrl/⌘+I reads the type at the cursor.

Hidden code before the reader's, such as imports or a running example's definitions, goes
in a child `<template data-prelude>` (folded, shown on request) or `<template data-setup>`
(never shown); the editor knows what it defines (docs/plan.md D49). In Markdown, a fence
marked `prelude` or `setup` before a playground fence does the same.

An exercise adds hidden tests in `<template data-tests>`: the package's `check` output runs
them after the reader's code and shows a verdict for each. In OCaml:

```html
<code-playground language="ocaml" share="double" storage="local" start="edit">
  <template data-setup>let square x = x * x</template>
  <template data-tests>let () = Check.equal "double 2" ~expected:4 (fun () -> double 2)</template>
  let double x = (* your code *) 0
</code-playground>
```

In Solid, the same are `<Playground setup="…" prelude="…" context={[{ name: "tests", text,
role: "tests" }]}>`. `lib.checkExercises` checks a site's own exercises in its build
(docs/guide.md).

Outputs can live anywhere on the page, each styled on its own: `tabs="none"` (or a list of
ids) on `<code-playground>` limits its tabs, and `<code-playground-output for="p1"
output="run" controls>` shows one output where it is placed (docs/plan.md D40).

A host that keeps code and outputs in a shared document listens for `playground-change`,
`playground-items` and `playground-state`, and calls `applyChanges()`, `seed()` and `run()`
(which, as the Run button, produces every output that runs on Run, D56) or sets `code`
(docs/plan.md D38). A page can start the language server on a reader's action
without running anything (`activate()`, D54), pass a run its own parameters
(`run(output, { args })`), keep ranges marked in the editor and every output (`mark(ranges)`), and
follow what is linked through `playground-link` (D52).

### In an npm build (Solid, Astro)

`packages.npm` is the npm package `code-playgrounds`. Its exports: `code-playgrounds/solid`
(`<Playground>`, a headless `createPlayground()`) and `/solid/playground.css`;
`code-playgrounds/astro` (the integration); `code-playgrounds/element` and `/element/define`;
`code-playgrounds/highlight`; `code-playgrounds/items`; `code-playgrounds/core` and
`/protocol`; `code-playgrounds/headers`; `code-playgrounds/serve` (`serveDirectory`, a built
directory with its headers); `code-playgrounds/build` (`assembleSite`, `verifySite`),
`/precompute` and `/exercises`; `code-playgrounds/worker` (`serve()`, for a language's worker);
`code-playgrounds/testing` (a server and a handle for browser tests, docs/guide.md). It also
installs the `playgrounds` command as a bin. A site built with nixpkgs' `importNpmLock`
installs it from the store:

1. Link `nix build .#npm` to `.playgrounds` in the site (git-ignored), add
   `"code-playgrounds": "file:.playgrounds"` to its `package.json`, set `install-links=true` in its
   `.npmrc`, and run `npm install` to update the lock.
2. Build `node_modules` with the store path in place of that entry:

   ```nix
   pkgs.importNpmLock.buildNodeModules {
     npmRoot = ./site;
     nodejs = pkgs.nodejs;
     derivationArgs = {
       npmDeps = pkgs.importNpmLock {
         npmRoot = ./site;
         packageSourceOverrides."node_modules/code-playgrounds" = inputs'.playgrounds.packages.npm;
       };
       env.npm_config_install_links = "true";
     };
   }
   ```

3. In Astro, add `playgrounds({ dir, base: "/playgrounds/" })` from `code-playgrounds/astro`, with
   `dir` the built playgrounds directory. Fences such as ` ```ocaml playground ` become
   playgrounds, with Sätteri (Astro 7's default) or the unified processor. In a Solid island
   (Solid 2: `solid-js`, `@solidjs/web` and `@astrojs/solid-js` 8):
   `<Playground client:visible language="ocaml" code="…" />`. Its `base` prop sets where
   the playgrounds are (default `/playgrounds/`). The props that make the playground
   (language, code, files) are read once.
4. Add `precompute` to a fence (` ```ocaml playground precompute `), or `precompute: "all"` to
   the integration's options, and its outputs are computed when the site builds: readers see
   them before any engine downloads. Other static sites run
   `node packages/build/precompute.ts <site> <playgrounds>` on `<code-playground precompute>`
   elements (docs/plan.md D41).

`tests/consumer` is such a site, built by `checks.consumer` and run in three browsers. A site
that uses Astro's `security.csp` needs nothing more: the integration adds the hash of Solid's
hydration script, which Astro leaves out. It also writes the headers for the site's URL base and
checks the built site (`verify`, an error by default).

## Adding a language

Read `docs/guide.md`, then copy a template: `templates/typescript/` or `templates/rust/` (the
λ-calculus, a complete package each). The guide names the built-in package on each route (C
by Emscripten, Rust by wasm-bindgen, GHC, JavaScript, OCaml) and what a built-in language
touches in this repository.
`docs/protocol.md` is the full protocol. Check a package with the conformance kit, with the
`playgrounds` command (the dev shell has it; the npm package installs it as a bin):

```bash
playgrounds check path/to/package [options.json]
```

A site's own cells and exercises are checked against a built package with
`lib.checkExercises` or `playgrounds exercises <package> <dir> [--mode gaps]` (`docs/guide.md`,
"Checking a site's cells and exercises"). `playgrounds compose` prints the document a host sends
for a playground's hidden parts, and `playgrounds precompute` fills a built site's
`<code-playground precompute>` elements.

A package's workers can run on a remote the site operates instead of in the reader's browser
(`docs/protocol.md` §3.2, §8; `docs/plan.md` D71). `playgrounds engines <package> <dir>` writes
what a remote serves, and `playgrounds check <package> --engines <dir>` runs the kit through a
remote of its own on loopback (`--remote <url>` through one that runs). The page's side is not
built yet.

## Development

Needs Nix with flakes. `direnv allow` (or `nix develop`) enters the dev shell; `menu` lists
the commands.

```bash
tests        # unit tests
lint         # Biome and TypeScript
check        # every check, the gate before a commit
```

To try a site with engines on a remote, build a package, write its engines directory and serve both
from the repository (the engine server is AGPL-3.0-or-later and not in the `playgrounds` npm
package; `unsafe-process` contains nothing, so it listens on loopback only; `--sandbox
bubblewrap` is the jail, for a machine set up as `docs/remote.md` says):

```bash
playgrounds engines <package-dir> engines                    # a built language package
playgrounds serve result --engines engines --sandbox unsafe-process --listen 127.0.0.1:8080
```

It serves the directory with its headers, answers the wire and `GET /info` on the same port, and
prints a ticket secret once (`secret <hex>`). Without the directory it is the engine server alone.
To run one for a site, with jails and limits, as a NixOS service: `docs/remote.md`.

The flake has two locks: `flake.lock` (nixpkgs and flake-parts) and `nix/inputs/flake.lock`
(every other input, the partition's). `nix flake update --flake ./nix/inputs` moves the
second; `up` updates both and commits them. `checks.partition-pins` fails when the partition's
nixpkgs or flake-parts is not the root's revision.

`nix build .#site` builds this repository's own site (`site/`): every language's examples as
playgrounds, the guide and the protocol, a static directory with its `_headers`.

Version control is Jujutsu. `docs/plan.md` records the architecture and its decisions;
`AGENTS.md` is for coding agents.

## Licence

GPL-3.0-or-later. See `LICENSE`.

`packages/remote`, the supervisor that runs a site's engines on a machine the site operates, is
AGPL-3.0-or-later (`packages/remote/LICENSE`): a network service owes its source to its
users, which the GPL's duties on distribution do not give. It combines with the rest by
section 13 of both licences. The wire it speaks, `stdioEndpoint()`, the token signer and the
ready-made workers are GPL, so a client, another remote or a worker in any language owes nothing
to it. The `code-playgrounds` npm package does not contain it. An operator who changes it sets
`source`, the URL its welcome gives to its users.
