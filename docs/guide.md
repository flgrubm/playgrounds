# Adding a language

How to make a language playable: an editor with diagnostics, hover and completion, a Run
button, and any other outputs, in any page that uses these playgrounds. The protocol is
`docs/protocol.md`; this guide is the route through it.

Two complete examples, the same λ-calculus with five outputs. Copy one to start:

| Template | Server | Build |
|---|---|---|
| `templates/typescript/` | about 500 lines of TypeScript on `serve()` | `modules/languages/lambda-template.nix` |
| `templates/rust/` | about 900 lines of Rust and 20 of JavaScript, JSON-RPC by hand, with `cargo test` | `modules/languages/lambda-template-rust.nix` |

`languages/logic/` is a larger server of the TypeScript kind: one script on a Rust library built to
WebAssembly, with proofs built step by step through `playground/action`, serving five packages
that differ by `config.json` (`docs/plan.md` D37).

## What you build

A **language package**, a directory:

| File | What |
|---|---|
| `source.json` | the manifest without hashes: id, name, extensions, grammar, workers, outputs, examples, licence |
| `<name>.tmLanguage.json` | a TextMate grammar |
| worker scripts and their files | your compiler, interpreter or checker, compiled for the browser |
| `examples/` | programs, each with the text its run prints (`.expected`) |

`lib.mkLanguage` turns it into a package (it adds hashes and sizes); `lib.checkLanguage` tests
it; `flakeModules.default` puts it on a site.

## 1. Choose a runtime

Your code runs in a Web Worker inside a sandboxed frame: no network, no storage, no
SharedArrayBuffer and so no threads. A WebAssembly feature that not every browser has (JSPI,
say) needs a variant without it to fall back to (protocol §3).

- **WebAssembly** if your toolchain compiles to it: Rust (`wasm32-unknown-unknown`,
  wasm-bindgen), OCaml (wasm_of_ocaml), Haskell (GHC's WebAssembly backend), C and C++
  (Emscripten or wasi-sdk).
- **JavaScript** otherwise, or as a fallback: TypeScript, js_of_ocaml, Scala.js.
- **One classic script per worker.** Chromium starts no module worker from the frame's
  `blob:` URL. Bundle to one file (Vite, esbuild) and load more with `importScripts` or
  `import()` of `self.playground.url(path)`.
- **No blocking reads.** Nothing can block waiting for input. A server that reads stdin must
  instead take messages from a function your glue calls, as Koka's does
  (`docs/plan.md` D7).

A built-in package on the same route as yours is the best example after the templates. Each
is `languages/<id>/` and `modules/languages/<id>.nix`, with its decision in `docs/plan.md`.

| Route | Packages |
|---|---|
| A server in TypeScript on a C program built by Emscripten | `lua`, `scheme`, `sql` (sql.js), `prolog` (swipl-wasm), `python`'s runner (Pyodide) |
| A server in TypeScript on a Rust crate built by wasm-bindgen | `logic` (deduxit), `gleam` (the compiler), `rust` (rust-analyzer), `python`'s editor (ty) |
| A server in TypeScript on GHC's WebAssembly backend | `haskell`, `agda`, `koka` |
| A server in TypeScript on a compiler or interpreter in JavaScript | `typescript`, `effekt` (Scala.js), `sml` (SOSML) |
| A server in Rust, JSON-RPC by hand, as `templates/rust` | `typst` |
| A toplevel built by wasm_of_ocaml, with a js_of_ocaml variant to fall back to, under a TypeScript server; Merlin by js_of_ocaml | `ocaml`, `oxcaml` |
| An existing worker behind an adapter | `rocq` (coq-lsp) |

Most put the language server and the runner in two workers, so a long run never holds the
editor.

## 2. Speak the protocol

Each message, both ways, is one JSON-RPC 2.0 message as a string, through `postMessage`.

| You receive | You answer |
|---|---|
| `initialize` | your LSP capabilities, plus `experimental.playground = { version: 1, outputs }` |
| `textDocument/didOpen`, `didChange`, `didClose` | nothing; publish `textDocument/publishDiagnostics` |
| `textDocument/hover`, `completion`, … | as LSP says |
| `playground/produce { output, textDocument, trigger, range?, context? }` | `{ status, items }`; stream earlier items with `playground/items` |
| `$/cancelRequest` | stop if you can; the host restarts you after a timeout anyway |

**Items** are typed: `text/plain`, `text/x-ansi` (stdout and stderr), `code` (highlighted
by a grammar), `tree`, `graph`, `table`, `diagnostics`, `verdicts`, `image/svg+xml`. The
host draws them in the page's style. Prefer them to a renderer of your own.

**In TypeScript**, `serve()` does all of this: you write the handlers
(`templates/typescript/src/server.ts`). Import it from `playgrounds/worker`, and the protocol's
types from `playgrounds/protocol`: the npm package, installed as the README's "In an npm
build" says. In this repository they are `packages/worker` and `packages/protocol`, which the
templates import by path.

- `diagnose`, `hover` and `completion` answer the editor; `produce` has one function per
  output; `action`, `release` and `reset` serve items with `ref` and `actions`.
- Any other LSP request (inlay hints, signature help, semantic tokens) goes in `requests`, by
  method, with its capability in `capabilities`.
- A produce function gets the `document`, the `trigger`, `range`, `context`, `args` and
  `firstLine`, streams with `emit(items)`, announces steps with `step(name)`, and sees a cancel
  on `signal`. It returns a status, or a status and items.

**In another language**, write a function `handle(message: string)` and a JavaScript
glue of a few lines:

```js
self.addEventListener("message", (e) => instance.handle(e.data));
// and from your code: self.postMessage(responseString)
```

- Rust: `templates/rust`. `Worker::handle(&mut self, message: &str) -> Vec<String>`
  returns the messages to post, so the server has no I/O and `cargo test` drives it;
  `glue.js` posts them.
- OCaml: `Js_of_ocaml.Js.export`, or the toplevel's own glue (`languages/ocaml`).
- Haskell: `foreign export javascript "handle"` with GHC's JSFFI (`languages/haskell`).

## 3. Your files

Before your entry runs, the frame's bootstrap gives the worker its world:
- `fetch("path/in/package")` answers your package's files, and only those.
- `self.playground.url(path)` is a `blob:` URL of a file, for a loader that wants a URL.
- `self.playground.starting(promise)` holds readiness, if your loader finishes
  asynchronously.

`self.location` is a `blob:` URL. Never build a file's URL from it.

## 4. A grammar

A TextMate grammar colours your code everywhere: the editor before anything loads, static
pages (Shiki), apps, and VS Code. Use the conventional scope names (`keyword.control`,
`keyword.operator`, `string.quoted`, `comment.line`, `entity.name.function`,
`variable.parameter.function`). A parameter is `variable.parameter.function`: the host colours
that, and not the shorter `variable.parameter`.

**No `markup.*` scopes.** A theme gives `markup.underline`, `markup.italic` and `markup.inserted`
the styles of prose (underline, italics, strings, diff colours). A grammar that borrows them to
get a colour makes parameters look like strings in italics. The kit warns of every `markup.*`
scope.

Regular expressions must work under Shiki's JavaScript engine. The kit checks every rule and
tokenizes every example.

### Word characters

`editor.wordChars` in the manifest lists the characters a word has besides letters, digits and
`_`: Koka's `-'?`, OCaml's `'`. The word at the cursor, which completion filters by, and word
motions (Ctrl+arrow, double click) then treat `foo-bar` or `x'` as one word. Without it,
completing `foo-ba` offers nothing for `foo-bar`, because the word under the cursor is `ba`.
Give only the characters an identifier really has: letters, digits, `_` and whitespace are not
allowed. The kit's `wordCompletion` option checks it (below).

## 5. Build it with Nix

Build the workers as your project builds anything: `templates/typescript/build.ts` bundles
the server into one classic script with Vite; `modules/languages/lambda-template-rust.nix`
builds the Rust template with crane and rust-overlay (inputs your flake then needs too).
Then, in your project's flake, with this repository as an input `playgrounds`:

```nix
packages.my-language = inputs.playgrounds.lib.mkLanguage pkgs {
  id = "my-language";
  src = myWorkers;                       # a derivation with the files source.json lists
  source = lib.importJSON ./playground/source.json;
};
checks.my-language-playground = inputs.playgrounds.lib.checkLanguage pkgs
  config.packages.my-language {
    diagnostic.text = "an erroneous program";
    invalid.text = "a program that does not parse";
    hover = { text = "a program"; line = 0; character = 4; contains = "its type"; };
    completion = { text = "pre"; line = 0; character = 3; label = "prelude"; };
  };
```

### The conformance kit

`checkLanguage` runs the conformance kit under Node.js; `playgrounds check <package-dir>
[options.json]` runs it on a built package, with the same options as JSON. It checks:
- the manifest, the files and the grammar (a warning for each `markup.*` scope);
- `initialize`;
- diagnostics, hover and completion, and with their options inlay hints, signature help,
  definition and word completion;
- every output on every example, once for each trigger it declares, with the example's hidden
  parts composed as a host does; the text of the outputs Run produces against the example's
  `expected` text, and each output's printed text against its `expectedOutputs` file;
- with `invalid`, that each `change` output answers a document it cannot be produced from with
  status `error` and its reason (protocol §5.2);
- cancellation;
- that the worker requested nothing outside its files.

| Option | Needs | Passes when |
|---|---|---|
| `diagnostic` | `text` | the server reports at least one diagnostic |
| `invalid` | `text` | every `change` output answers it with `error` and items. Usually the same text as `diagnostic.text`: a document the package cannot parse. |
| `hover` | `text`, `line`, `character`, `contains` | the hover's **plain text** (fences removed) contains `contains` |
| `completion` | `text`, `line`, `character`, `label` | the completion list has an item `label` |
| `inlayHints` | `text`, `range?`, `contains` | a hint's label contains `contains` |
| `signatureHelp` | `text`, `line`, `character`, `contains` | a signature's label contains `contains` |
| `definition` | `text`, `line`, `character`, `target?` | the server gives a place, starting at `target` (`{ line, character? }`) if given |
| `wordCompletion` | `text`, `line`, `character`, `label` | the manifest has `editor.wordChars`, `label` has one of them, and completion offers `label` |

An example in the manifest takes `expected` (the text of what Run prints), `expectedOutputs`
(`{ <output id>: path }`, the output's text in the form `itemsToText` prints, protocol §5.3; for
an output of any trigger), `status`, and the hidden parts `setup`, `prelude` and `tests`. The
kit composes the document (`composeDocument`), sends `firstLine`, and passes the tests in
`context`, so an example with a hidden setup is checked as a page would run it.

`playgrounds check <package-dir> --update <examples-dir>` writes the files it would compare
(`expected`, `expectedOutputs`) into `<examples-dir>`, named relative to their example's
directory, instead of comparing them. Review the diff, then commit. In a flake, run it from an app
(`nix run .#<id>-expected`), never as a check.

## 6. Put it on a site

A site whose flake imports `flakeModules.default`:

```nix
perSystem = { inputs', ... }: {
  playgrounds.custom.my-language = inputs'.my-language.packages.my-language;
};
```

On a page:

```html
<code-playground language="my-language">your example</code-playground>
```

### From your project's flake

A project that makes a language, or a library for a built-in one, exports a flake-parts
module; a site imports it beside `flakeModules.default`, and gets the language without
naming its package.

```nix
# A module of the project's flake. `withSystem` is the project's, so the
# exported module reaches the project's packages from the site's flake.
{ withSystem, ... }:
{
  flake.flakeModules.playgrounds = {
    perSystem = { system, ... }: {
      # A language of its own:
      playgrounds.custom.my-language =
        withSystem system ({ config, ... }: config.packages.my-language);
      # Or a library for a built-in engine:
      playgrounds.languages.ocaml.libraries =
        [ (withSystem system ({ config, ... }: config.packages.my-library)) ];
    };
  };
}
```

```nix
# The site's flake.
imports = [
  inputs.playgrounds.flakeModules.default
  inputs.my-project.flakeModules.playgrounds
];
perSystem.playgrounds.languages.ocaml = { enable = true; libraries = [ /* the site's own */ ]; };
```

### Two engines of one built-in language

A site that needs two sets of libraries (say, a lesson on optics and one on parsers) builds
two packages from the same engine, each under its own id, name and aliases, and adds both
through `custom`:

```nix
perSystem = { config, pkgs, ... }: {
  playgrounds.custom = {
    ocaml-optics = inputs.playgrounds.lib.mkOcamlEngine pkgs {
      id = "ocaml-optics";
      name = "OCaml with optics";
      aliases = [ "optics" ];
      libraries = [ config.packages.optics ]; # the site's own library
    };
    ocaml-parsers = inputs.playgrounds.lib.mkOcamlEngine pkgs {
      id = "ocaml-parsers";
      aliases = [ "parsers" ];
      libraries = [ pkgs.ocamlPackages.angstrom ];
    };
  };
};
```

```html
<code-playground language="optics">…</code-playground>
<code-playground language="parsers">…</code-playground>
```

Each package has its own toplevel, interfaces for Merlin and downloads: a program that uses
the other's library is an error there ("Unbound module"). Ids and aliases are unique on a
site: `aliases` defaults to `[ "ml" ]`, so give each package its own, or `[ ]`.
`checks.ocaml-engines` builds two such packages and tests this.

Contributions merge: `custom` joins by id; an engine's `libraries`, `modules` and `sources`
concatenate (lists) or join by name (attribute sets); `packages` and `extensions` concatenate.
Two modules that both set one name, or both set an argument that is not a collection (such as
Haskell's `language`), are an error.

## In this repository

A built-in language touches these files, besides its own:

| File | What it gets |
|---|---|
| `languages/<id>/` | workers, grammar, examples, `source.json`, unit tests beside the code; a vendored file's licence beside it |
| `modules/languages/<id>.nix` | a header comment; `packages.<id>`, `checks.<id>-conformance` and `checks.<id>-examples` (`lib.checkLanguage`) and any other check; `flake.playgroundEngines.<id>` (`pkgs: args: package`), which `playgrounds.languages.<id>` calls; for a language with arguments also `lib.mk<Name>Engine` |
| `modules/playgrounds.nix` | the package in `packages.playgrounds`, and `<id>.enable` in `checks.flake-module` |
| `modules/site.nix` | the site's languages, and the list `checks.site` looks for |
| `modules/e2e.nix`, `tests/<id>.spec.ts` | the package for Playwright, and a spec: run, hover and an error in three browsers |
| `docs/plan.md` | a decision: the route, what works and what does not, sizes, and why |
| `README.md`, `AGENTS.md`, `package.json` | the languages table (sizes in brotli), the status, the description |

`check` builds and tests all of it; `e2e tests/<id>.spec.ts` runs the browsers.

## Checking a site's cells and exercises

A site that keeps its code cells and exercises in files can have its flake prove that they
behave, in each worker variant of the built package, under Node:

```nix
checks.cells = inputs.playgrounds.lib.checkExercises pkgs {
  package = config.packages.ocaml; # a built language package
  src = ./cells;
};
```

Under `src`, a file with one of the package's extensions is a **cell**: every output that runs
on Run must answer `ok` with no error or warning item. A directory holding `template.<ext>` and
`solution.<ext>`, and optionally `setup.<ext>`, `prelude.<ext>` and `tests.<ext>`, is an
**exercise**. The `mode` says what is checked, and is never guessed from a file that is
missing:

- `mode = "tests"` (the default): a `tests` file is required. The template must compile and fail
  every verdict of the `output` (default `check`), the solution must pass every one. The tests
  are a `context` file of role `tests`.
- `mode = "gaps"`: no tests file. The template must run (its Run outputs answer `ok`, even with
  warnings), and the solution must run clean, as a cell does.

```nix
checks.gaps = inputs.playgrounds.lib.checkExercises pkgs {
  package = config.packages.ocaml;
  src = ./gap-exercises;
  mode = "gaps";      # output = "verdicts" names another output for the tests
};
```

Setup and prelude go at the start of the document as the host composes it (`composeDocument`,
protocol §4.2): each closed by the manifest's `document.terminator`, if it has one, and the
request carries `firstLine`, the line where the code starts. `playgrounds compose <package-dir>
--exercise <dir> [--part solution]` prints that document, so a failing exercise can be run by
hand.

Without Nix: `playgrounds exercises <package-dir> <dir> [--output <id>] [--mode tests|gaps]`
(or `node packages/conformance/exercises.ts …`, and `playgrounds/exercises` from the npm
package). It names each failing cell or exercise and why, and exits 1.

For the OCaml package, `lib.ocamlCheck pkgs` is the Check library as the findlib package
`playground-check` (module `Check`), so native runs of the same tests use the same API.

## Checklist

- [ ] Every worker is one classic script and loads its files through the world.
- [ ] `initialize` answers the manifest's outputs exactly.
- [ ] An output declares at least one trigger, and `needs` only with `demand`.
- [ ] A language whose phrases end with a token (OCaml's `;;`) declares it as
      `document.terminator`, so a hidden setup is a closed phrase.
- [ ] Each `run` starts fresh; a runaway program is the host's timeout, not a hang of the
      editor (put the language server in a worker of its own if runs can be long).
- [ ] A worker that runs a program in steps (a toplevel's phrases, a check's properties)
      announces each with `step(name)` (`playground/progress`): the time limit then applies to
      each step, and a timeout names it. One that reads `firstLine` counts its own line numbers
      from the reader's code.
- [ ] Positions are UTF-16 code units, as LSP and the editor count.
- [ ] The grammar passes the kit; examples cover an error (`"status": "error"`).
- [ ] No file in the built package is over 25 MiB: `assemble` stores a larger one as parts,
      which the host joins, so the worker sees it whole. Cloudflare Workers static assets accept
      no larger file. A worker entry script must stay under the limit.
- [ ] Nothing to do for size on a static host: `assemble` gzips every file whose extension
      hosts do not compress (anything but `.js`, `.mjs`, `.json`, `.wasm`, `.html`, `.css`,
      `.svg`, `.txt`, `.map`) when that saves 10 %, and the host decodes it, so the worker reads
      the original bytes. Data gzip barely shrinks is left alone.
      To keep a file as it is, give it one of those extensions.
- [ ] Every file's licence is compatible with the sites that will serve it.
