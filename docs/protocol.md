# The language-package protocol, version 1

What a language package provides, and how a host talks to it. Read this to make a language
playable. Approved by the author 2026-11-30 (`docs/plan.md` D2–D4).

- The TypeScript types and validators are `packages/protocol`.
- The JSON Schemas generated from them are in `schemas/`.
- The conformance kit (`packages/conformance`, `lib.checkLanguage` in Nix) checks a package
  against this document.

## 1. A package

A package is a directory:

```
manifest.json           written by mkLanguage from what you give it
<grammar>.tmLanguage.json
<worker files>          scripts, .wasm modules, data: anything the workers read
<examples>
```

Each file is named by its content in the built package. `manifest.json` lists every file
with its sha256 and sizes. The host fetches the manifest and the grammar on its own origin
before the reader activates anything. It fetches the worker files only on activation, then
checks their hashes and hands them to the sandbox frame.

**No file in the built package is larger than 25 MiB** (26 214 400 bytes). Why: Cloudflare
Workers static assets refuse a larger file, so a site that serves the package from there could
not deploy it. `mkLanguage` (`assemble`) stores a larger file as parts: `<path>.part0`,
`<path>.part1`, … of at most 24 MiB each, and removes the original. A file of exactly 25 MiB
stays whole. The worker is not affected: the host joins the parts, so `fetch(path)` and
`self.playground.files` give the whole file under its own path. A script's embedded data
takes more room than the data (js_of_ocaml's `--file` about 2.5 times).

A file's manifest entry then carries `parts`: `{ path, hash, bytes, compressed }` for
each piece, in order. The entry's own `hash` and `bytes` are the whole file's, and `compressed`
is the pieces' added up. The host fetches each part, checks its sha256, and hands the worker
one file made of them, without a joined copy in memory; the whole file's sha256 is checked at
build time (the conformance kit), since the parts' hashes come from the same manifest. A
worker's entry script is never stored in parts.

**Files a host does not compress are stored as gzip.** A static host compresses a response
only for some content types (Cloudflare: JavaScript, WebAssembly, JSON, HTML, CSS, SVG, plain
text, source maps). A file with another extension (`.bin`, `.so`, `.zip`, …) goes out at full
size. `assemble` therefore gzips (maximum level) every file whose extension is not `.js`,
`.mjs`, `.json`, `.wasm`, `.html`, `.css`, `.svg`, `.txt` or `.map`, if that makes it at least
10 % smaller. It does so before splitting, so parts are pieces of the gzip stream. The entry
then carries `encoding: "gzip"` and `decoded`, the size after decoding. Its `hash`, `bytes`
and its parts' are the stored bytes' (the stream's), and `compressed` is `bytes`: the stored
file is what a reader downloads. A worker's entry script is never encoded.

The host checks each part's or the file's sha256 on the stored bytes, then decodes the stream
(`DecompressionStream("gzip")`, piped from the joined Blob, so no extra whole-file buffer) and
hands the worker the decoded file under its own path. The worker is not affected: `fetch(path)`
and `self.playground.files` give the original bytes. The conformance kit decodes the same way
and checks that the decoded size equals `decoded`.

## 2. The manifest

Schema `schemas/manifest.v1.json`. A host ignores keys it does not know, so a field can be
added without a new version.

| Field | Meaning |
|---|---|
| `manifest` | `1` |
| `id` | `[a-z][a-z0-9-]*`: the package's name, and what code fences say |
| `name`, `version`, `description?`, `license` | for people; `license` is SPDX |
| `aliases` | more code-fence labels (`ml` for OCaml) |
| `extensions` | file extensions, with the dot |
| `grammar` | `{ scopeName, path, embedded?, hash? }`: a TextMate grammar (§6). `hash` is its sha256 (hex), which `assemble` writes and the host checks before use. |
| `editor?` | `{ comments?, brackets?, indentUnit?, wordChars?, module? }`. `wordChars` lists the characters a word has besides letters, digits and `_` (Koka's `-'?`, OCaml's `'`): completion filters by the word at the cursor. `module` is a CodeMirror `LanguageSupport` module that replaces the grammar inside the editor. |
| `workers` | one or more workers (§3) |
| `outputs` | what the package can produce (§5): tabs the UI shows before activation |
| `examples` | `{ name, path, expected?, status? }`. The conformance kit runs each and compares the text (text, ANSI and code items) of every output that runs on Run, in order, with `expected`, and each one's status with `status` (default `ok`; `error` for an example that shows an error). |
| `renderers?` | `{ kind, module, hash? }` for each kind of your own (§5.4); `hash` as for the grammar |

## 3. Workers

```ts
{ id: "server", serves: ["lsp", "outputs"], variants: [wasmVariant, jsVariant] }
```

- **`serves`** tells the host's router (§4.3) which methods go to the worker. One worker
  serving both is the usual case. A package whose language server and runner are separate
  programs (Merlin and the OCaml toplevel, say) declares two.
- **`variants`** are tried in order. The host takes the first whose `probes` (WebAssembly
  features: `gc`, `exceptions`, `exnref`, `tail-calls`, `jspi`, `simd`, `memory64`,
  `multi-memory`) all validate in the reader's browser. If that variant then fails to
  start, the host takes the next one for the rest of the page's life.
- **A variant** has these fields:
  - `runtime`: `wasm` or `js`.
  - `entry`: the worker script.
  - `files`: everything the worker may read, the entry included.
  - `module?`: a module worker, instead of classic. Chromium does not start a module
    worker from the frame's `blob:` URL (Firefox and WebKit do), so prefer a classic script:
    bundle to one file and load asynchronously; the world queues early messages.
  - `policy`:
    - `wasm` if it compiles WebAssembly;
    - `eval` if it also evaluates JavaScript at run time (a js_of_ocaml toplevel, a compiler
      whose output is JavaScript).

### 3.1 The worker's world

A worker runs in a dedicated Web Worker, started by the sandbox frame from a `blob:` URL.
The frame's origin is opaque, and its policy allows no request.
- **No network.** `fetch` answers only the package's own files. `XMLHttpRequest`,
  `WebSocket` and `EventSource` fail.
- **No storage.** IndexedDB, caches and cookies are unavailable.
- **Your files.** Before your entry runs, the frame's bootstrap installs:
  - `fetch(path)` for any path in your variant's `files`, relative to the package's root
    (`fetch("stdlib/prims.cmi")`). WebAssembly is served as `application/wasm`, so
    `WebAssembly.instantiateStreaming(fetch("x.wasm"))` works.
  - `importScripts(path)` (classic workers) for any of your scripts.
  - `self.playground.url(path)`: a `blob:` URL of a file, for a loader that wants URLs.
  - `self.playground.files`: the paths you have.
  - `self.playground.node`, only under the conformance kit in Node.js, never in a browser:
    `{ getBuiltinModule }`, for code that must work differently there (Node cannot
    `import()` a `blob:` URL). The kit's world has no `process`, as a browser worker has
    none.
  - `self.playground.starting(promise)`: your worker is not ready until every promise given
    to it resolves, and is *unavailable* if one rejects. For a runtime that loads after your
    entry returned (a WebAssembly module): without it the host would call the worker ready
    too soon, and a module that does not compile could not fall back to the next variant.

  `self.location` and `import.meta.url` are `blob:` URLs. Never build a file's URL from
  them; use `fetch(path)` or `playground.url(path)`.
- **Messages.** Every message you receive is one JSON-RPC 2.0 message as a string. Every
  message you send must be one too, sent with `self.postMessage(string)`. Anything else you
  post is dropped. Messages that arrive before your entry has added its `message` listener
  are kept and delivered when it does.
- **Failure.** If your entry throws, or a promise given to `starting` rejects, or an
  unhandled rejection happens before the worker is ready, the frame tells the host that
  this variant is *unavailable*, and the host tries the next one. Later
  failures restart the worker (§4.4).

You need no library for this. In TypeScript, `serve({ … })` gives you the loop
(`playgrounds/worker` in the npm package, `packages/worker` here). `templates/rust` shows it
by hand in Rust; `languages/koka` and `languages/rocq` drive an existing server from a worker
of their own.

## 4. The connection

One JSON-RPC 2.0 connection per page and language, with LSP's conventions:
- request ids are numbers or strings;
- `$/cancelRequest` cancels a request;
- errors use LSP's codes (`RequestCancelled` -32800, `MethodNotFound` -32601, and so on).

### 4.1 Initialisation

The host sends `initialize`. Its `capabilities` are LSP's, plus:

```json
"experimental": { "playground": { "version": 1, "kinds": ["text/plain", "text/x-ansi", …] } }
```

`kinds` lists the item kinds the host renders (§5.3). Answer with your LSP capabilities,
plus, from the worker that serves `outputs`:

```json
"experimental": { "playground": { "version": 1, "outputs": [ …the manifest's outputs… ] } }
```

The conformance kit checks that these equal the manifest's.

### 4.2 Documents

Each playground on a page is one document: `playground:///<id>/<name><extension>`. The
host sends `textDocument/didOpen`, `didChange` and `didClose` to every worker. Changes use
full-document sync (`TextDocumentSyncKind.Full`) unless your `initialize` result asks for
incremental. Many documents may be open at once: they are separate playgrounds, sharing
your worker.

### 4.3 The router

When a package has several workers, the host routes each message as follows:
- `initialize`, `shutdown` and document sync go to all workers;
- every other LSP method goes to the worker that serves `lsp`;
- `playground/*` goes to the worker that serves `outputs`.

It merges `initialize` results and renumbers requests a worker sends the host, so ids never
collide. A worker therefore never needs to know about the others.

### 4.4 Timeouts and restarts

The host times every `playground/produce` and `playground/action` request:
- `timeoutMs` from the output's declaration;
- otherwise 5 s for `run` and `demand`, and 2 s for `change`.

A worker that announces its steps (`playground/progress`, §5.2) gets the limit for each step:
every notice starts the time again.

When the time is up, the host:
1. sends `$/cancelRequest`;
2. waits 250 ms;
3. if there is still no answer, terminates the worker and starts it again;
4. replays `initialize` and every open document.

The editor's requests (hover, completion, semantic tokens and the rest) are timed too: one
left unanswered for 60 s restarts the workers the same way, so a check that never ends
cannot hold the editor.

A worker that computes without yielding cannot see a cancel, and that is fine: the restart
is the cancel. Keep nothing a reader would miss in a worker's memory beyond what replay
restores.

## 5. Outputs

### 5.1 Declarations

```ts
{ id: "desugar", title: "Desugared", triggers: ["change"], kinds: ["application/vnd.playground.code+json"] }
```

| Field | Meaning |
|---|---|
| `id` | `[a-z][a-z0-9-]*`. By convention, `run` is the program's output and `check` is exercises' verdicts. |
| `title` | the tab's label |
| `triggers` | when the host asks for it: `run` (the Run button, which produces every output with this trigger, in order), `change` (after a pause in typing), `demand` (when the reader asks, such as a selection's tree) |
| `needs?` | for `demand`: `selection` or `position`, which is then sent as `range` |
| `timeoutMs?` | the host's limit (§4.4) |
| `kinds` | the item kinds it may produce |

An output may declare `run` and `change` both. Do it only when producing is bounded (nothing
that can loop or run long), has no side effect a reader would mind, and answers well within the
`change` limit (§4.4). Running the reader's own program on each pause in typing does not qualify.

### 5.2 Methods

**`playground/produce`** (request, host → worker)

```ts
params: {
  output: string;                       // a declared id
  textDocument: { uri: string };
  trigger: "run" | "change" | "demand";
  range?: Range;                        // when the output needs one
  context?: { name: string; text: string; role: "prelude" | "setup" | "tests" }[];
  args?: unknown;                       // the page's parameters for this run (a seed, a count)
  firstLine?: number;                   // the line (from 0) where the reader's code starts
}
result: { status: "ok" | "error"; items?: Item[] }
```

- **`args`**, when present, are the page's parameters for this run, passed through as the page
  gave them (`el.run(output, args)`): read what your outputs understand, ignore the rest.
- **`firstLine`**, when present, is the line of the document (counted from 0) where the
  reader's code starts, after a hidden setup and prelude the host put before it (see below).
  Absent means 0. A package whose own messages carry line numbers (a compiler's, an
  exception's) may count from this line, so that they match the editor's numbers; positions
  in items stay the document's.
- **`context`** carries hidden files the page's author adds, in order:
  - a `prelude` runs before the document, and the reader sees it;
  - a `setup` runs before the document, and the reader does not see it;
  - `tests` run after the document, for a `check` output.

  The host this repository builds puts a page's setup and prelude at the start of the
  document instead (D49), so the language server sees them too: a package needs nothing for
  them, and its line numbers include them, unless it reads `firstLine`.
- **Status.** `status: "error"` means the program failed, through a compile error or an
  exception, and the items say how. A JSON-RPC error means the worker failed to produce at
  all.
- **An output that cannot be produced from this text.** The host reruns `change` outputs while
  the reader types, and keeps the last `ok` result on screen until a new one arrives. So a
  `change` output whose document does not parse, or does not check, for what that output shows,
  answers `status: "error"` with the reason (diagnostics or text), never `ok` with an error
  message as its items and never `ok` with no items. `ok` with no items means the document
  has nothing to show (no headings, no term). Declare `application/vnd.playground.diagnostics+json`
  or `text/plain` among the output's kinds for the reason. The conformance kit checks it for
  a document the package names (`invalid`, D64).
- **Fresh state.** Each `run` starts from a fresh environment: nothing of an earlier run or
  of another document is visible.

**`playground/items`** (notification, worker → host)

```ts
params: { request: number | string; items: Item[] }   // request: the produce's id
```

Stream items while the request runs, then answer it. Any items in the answer come after the
streamed ones.

**`playground/progress`** (notification, worker → host)

```ts
params: { request: number | string; step: string }   // step: "the phrase at line 3"
```

A step of the request begins. Once a worker sends one, the host's limit (§4.4) applies to
each step instead of the whole request, and a timeout names the step that ran too long. A
toplevel that runs phrases one by one sends one per phrase.

**`playground/action`** (request, host → worker)

```ts
params: { output: string; textDocument: { uri }; item: string; action: string; args?: unknown }
result: same as produce
```

This is a button that an item offered (`item.actions`), pressed by the reader. Its items
update the output, usually by `replace` of the item's `id`.

**`playground/release`** (notification, host → worker)

```ts
params: { refs: string[] }
```

The host no longer shows items carrying these `ref`s, so forget the state they stood for.

**`playground/reset`** (request, host → worker, no params, result `null`)

Forget every session and environment. The reader pressed Reset.

`$/cancelRequest` applies to `produce` and `action`. Answer a cancelled request with
error -32800, or at least stop streaming.

### 5.3 Items

```ts
interface Item {
  kind: string;            // below
  data: unknown;           // shape fixed by kind
  id?: string;             // a later item with the same id replaces it
  op?: "append" | "replace" | "clear";   // default append; clear removes the item with this id
  ref?: string;            // server-side state this item stands for (§5.2 release)
  actions?: { id: string; title: string; args?: unknown }[];   // buttons
  source?: Range;          // the part of the document it came from
}
```

An item's `source`, a mapping's `to` and a tree or graph node's `range` link the output to the
document: while the pointer is on that part of the output (or it has focus), the editor marks
the range, and a click scrolls to it.

The host validates every item, and treats every string as text, never as markup.

| Kind | `data` | The host shows |
|---|---|---|
| `text/plain` | `string` | text |
| `text/x-ansi` | `{ stream: "stdout" \| "stderr", text }` | text with SGR colours |
| `application/vnd.playground.code+json` | `{ language, text, mappings? }` | code highlighted by that package's grammar (`language` is a package id or alias, or `text`). `mappings: { from, to }[]` pairs a range of `text` (`from`) with the document's range it came from (`to`); hovering one highlights the other. |
| `application/vnd.playground.tree+json` | `{ label, kind?, range?, children? }` | a collapsible tree; a node's `range` highlights the document |
| `application/vnd.playground.graph+json` | `{ nodes: { id, label, kind?, range? }[], edges: { from, to, label? }[], layout? }` | a graph that the host lays out (`layered`, `tree` or `force`); a node's `range` highlights the document. Self-loops are drawn. |
| `application/vnd.playground.table+json` | `{ columns: string[], rows: (string \| number \| boolean \| null)[][] }` | a table |
| `application/vnd.playground.diagnostics+json` | LSP `Diagnostic[]` | a list linked to the editor. Live diagnostics while typing still use `textDocument/publishDiagnostics`. |
| `application/vnd.playground.verdicts+json` | `{ name, ok, message? }[]` | check results |
| `image/svg+xml` | `string` | an image; its scripts never run. `var(--pg-<name>)` (with an optional fallback) and `currentColor` take the page's values, so `fill="var(--pg-fg)"` follows the site's theme. Tokens: `fg`, `bg`, `muted`, `border`, `code-bg`, `accent`, `error`, `warning`, `ok`, `info`, `token-*`, `ansi-0`–`ansi-15`. |
| `text/html` | `string` | only through a renderer you declare (§5.4) |
| `application/vnd.<package>.<name>+json` | anything | only through a renderer you declare (§5.4) |

A `kind` attribute such as a node's `kind` is a class hook for styling (`pg-kind-<kind>`),
not a colour. Colours are the host's.

### 5.4 Renderers of your own

For a kind the host does not know, declare `renderers: [{ kind, module }]`.

The host runs `module` in a sandboxed frame of its own, separate from your workers. That
frame has no network, no eval and no WebAssembly, and allows inline styles. The module
exports:

```ts
export function render(data: unknown, element: HTMLElement, host: {
  tokens: Record<string, string>;   // the page's resolved design tokens: --pg-bg, …
  action(id: string, args?: unknown): void;   // as an item action
  resize(): void;                   // after a change of height
  // Links document ranges as hovering a part of an output does (null: none); the editor and
  // every output mark them. At most 64 ranges, 30 calls a second.
  link(ranges: Range[] | null, options?: { scroll?: boolean }): void;
  // What is linked and marked now (a part hovered anywhere, the page's marks), at once and on
  // every change: mark your own parts that overlap.
  onLinks(handler: (links: { linked: Range[]; marked: Range[] }) => void): void;
}): void | (() => void);            // optional cleanup
```

Prefer a built-in kind where one fits. A tree or a graph from your language looks like
everyone else's and follows the page's theme with no work from you.

## 6. The grammar

A TextMate grammar (JSON) with your `scopeName`. It colours everything:
- the editor before activation;
- static code blocks at build time (Shiki);
- client-side colouring of code blocks, in apps without a build step;
- your code items;
- VS Code, if you like.

Use the conventional scope names (`keyword.control`, `entity.name.function`,
`string.quoted`, `comment.line`, `constant.numeric`, …). The host maps scopes to its classes
by prefix, so the conventional names get colours with no work.

**Regular expressions.** These must work under Shiki's JavaScript engine, which translates
Oniguruma syntax to JavaScript's. The kit runs your grammar through it on your examples and
fails on any rule it cannot translate.

After activation, LSP semantic tokens (`textDocument/semanticTokens/full`) refine the
colours, if your server offers them.

## 7. Versioning

- **This is version 1.** Optional fields and new kinds or probes may be added within it; a
  host ignores what it does not know.
- **A breaking change** becomes version 2: `manifest: 2`, `experimental.playground.version:
  2` and methods under `playground/v2/`. A host may speak both.
- **`parts` (§1) is such an addition.** A host that does not know it fetches the file's own
  path, which a package with parts does not have, and fails with `HTTP 404` for it. It never
  loads part of a file.
- **`encoding` and `decoded` (§1) are such an addition, with a catch.** A host that does not
  know them hands the worker the stored gzip bytes, so the worker fails on reading the file;
  there is no clean refusal as with `parts`. `manifest` stays 1: `assemble` and the host come
  from one release and serve a package together (`mkPlaygrounds`), and a host older than
  this change cannot run a package built after it. The schema accepts `encoding: "gzip"` only.
  A second encoding is a new value of the same field and needs the host to know it first; a
  change to what the existing fields mean is version 2.
