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
SharedArrayBuffer.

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

**In TypeScript**, `serve()` from `packages/worker` does all of this: you write the handlers
(`templates/typescript/src/server.ts`).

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
`string.quoted`, `comment.line`, `entity.name.function`, `variable.parameter`).

Regular expressions must work under Shiki's JavaScript engine. The kit checks every rule and
tokenizes every example.

## 5. Build it with Nix

In your project's flake, with this repository as an input `playgrounds`:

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

`checkLanguage` runs the conformance kit under Node.js. It checks:
- the manifest, the files and the grammar;
- `initialize`;
- diagnostics, hover and completion;
- every output on every example, with the text of the outputs Run produces against its expected
  text;
- with `invalid`, that each `change` output answers a document it cannot be produced from with
  status `error` and its reason (protocol §5.2);
- cancellation;
- that the worker requested nothing outside its files.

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
on Run must answer `ok` with no error or warning item. A directory holding `template.<ext>`,
`solution.<ext>` and `tests.<ext>`, and optionally `setup.<ext>` and `prelude.<ext>`, is an
**exercise**: the template must compile and fail every verdict of the `check` output, the
solution must pass every one. Setup and prelude go at the start of the document, as the host
does (D49); the tests are a `context` file of role `tests`.

Without Nix: `node packages/conformance/exercises.ts <package-dir> <dir>`, or
`playgrounds/exercises` from the npm package. It names each failing cell or exercise and why,
and exits 1.

For the OCaml package, `lib.ocamlCheck pkgs` is the Check library as the findlib package
`playground-check` (module `Check`), so native runs of the same tests use the same API.

## Checklist

- [ ] Every worker is one classic script and loads its files through the world.
- [ ] `initialize` answers the manifest's outputs exactly.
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
