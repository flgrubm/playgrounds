/**
 * A language package's manifest, version 1 (docs/plan.md D2, approved by the
 * author 2026-11-30). `mkLanguage` writes it: the package's author writes
 * the source parts, the build adds every file's hash and sizes. The host
 * reads it before anything else of the package, to highlight, to label the
 * activation button with the download, and to show the outputs' tabs.
 *
 * Additive changes keep `manifest: 1`: a host ignores keys it does not know.
 */
import {
  array,
  boolean,
  type Infer,
  number,
  object,
  oneOf,
  optional,
  refine,
  type Schema,
  string,
  tuple,
} from "./schema.ts";
import { customKind, outputDecl } from "./outputs.ts";

/** A package's id, and every alias: what a code fence names. */
export const identifier = string({ pattern: /^[a-z][a-z0-9-]{0,63}$/ });

/**
 * A path inside the package: relative, forward slashes, no `..`, no
 * scheme; what the host appends to the package's base URL.
 */
export const packagePath = string({
  pattern: /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9._@+-]+(?:\/[A-Za-z0-9._@+-]+)*$/,
  maxLength: 512,
});

/**
 * The WebAssembly features a variant may need. Each has a probe in the core:
 * a module of a few dozen bytes that validates only where the feature is
 * (docs/plan.md D8).
 */
export const PROBES = [
  "gc",
  "exceptions",
  "exnref",
  "tail-calls",
  "jspi",
  "simd",
  "memory64",
  "multi-memory",
] as const;
export type Probe = (typeof PROBES)[number];

/**
 * The frame policies (D6): `wasm` allows compiling WebAssembly, `eval`
 * also evaluating JavaScript (a toplevel compiled by js_of_ocaml, a
 * compiler's JavaScript output).
 */
export const POLICIES = ["wasm", "eval"] as const;
export type Policy = (typeof POLICIES)[number];

/**
 * One piece of a file too large to serve whole (docs/protocol.md §1): its own
 * file in the package, with its own hash and sizes.
 */
export const partEntry = object({
  path: packagePath,
  /** sha256 of the part, hex. */
  hash: string({ pattern: /^[0-9a-f]{64}$/ }),
  bytes: number({ integer: true, minimum: 0 }),
  /** Its size compressed (brotli). */
  compressed: number({ integer: true, minimum: 0 }),
});
export type PartEntry = Infer<typeof partEntry>;

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export const fileEntry = refine(
  object({
    path: packagePath,
    /** sha256 of the whole file, hex: the host checks it before handing the file over. */
    hash: string({ pattern: /^[0-9a-f]{64}$/ }),
    bytes: number({ integer: true, minimum: 0 }),
    /** Its size compressed (brotli), what the reader's browser downloads. */
    compressed: number({ integer: true, minimum: 0 }),
    /**
     * Present when the file is stored as pieces: the host fetches these, in
     * order, instead of `path`, and joins them into the file. The file's own
     * `hash`, `bytes` and `compressed` are the whole's: `bytes` is the pieces'
     * sizes added up, and so is `compressed`.
     */
    parts: optional(array(partEntry, { maxItems: 1024 })),
  }),
  (f) => {
    if (f.parts === undefined) return undefined;
    if (f.parts.length === 0) return "parts is empty";
    const paths = f.parts.map((p) => p.path);
    if (new Set(paths).size !== paths.length) return "two parts share a path";
    if (paths.includes(f.path)) return "a part has the file's own path";
    if (sum(f.parts.map((p) => p.bytes)) !== f.bytes)
      return "the parts' bytes do not add up to bytes";
    if (sum(f.parts.map((p) => p.compressed)) !== f.compressed)
      return "the parts' compressed sizes do not add up to compressed";
    return undefined;
  },
);
export type FileEntry = Infer<typeof fileEntry>;

export const variant = refine(
  object({
    runtime: oneOf(["wasm", "js"] as const),
    /** The worker's script; one of `files`. */
    entry: packagePath,
    files: array(fileEntry, { maxItems: 4096 }),
    probes: optional(array(oneOf(PROBES))),
    policy: oneOf(POLICIES),
    /** A module worker (`type: "module"`), or classic. */
    module: optional(boolean()),
  }),
  (v) => {
    if (!v.files.some((f) => f.path === v.entry))
      return `entry ${v.entry} is not among the variant's files`;
    const paths = v.files.flatMap((f) => [f.path, ...(f.parts ?? []).map((p) => p.path)]);
    if (new Set(paths).size !== paths.length) return "two files or parts share a path";
    if (v.files.some((f) => f.path === v.entry && f.parts))
      return `entry ${v.entry} is stored in parts; a worker's script must be whole`;
    return undefined;
  },
);
export type Variant = Infer<typeof variant>;

export const SERVES = ["lsp", "outputs"] as const;

export const workerDecl = object({
  id: identifier,
  /** Which methods the router sends to this worker (D4). */
  serves: array(oneOf(SERVES)),
  /** Tried in order; the first whose probes pass is used (D8). */
  variants: refine(array(variant, { maxItems: 8 }), (vs) =>
    vs.length > 0 ? undefined : "a worker needs at least one variant",
  ),
});
export type WorkerDecl = Infer<typeof workerDecl>;

const bracketPair = tuple([string({ maxLength: 8 }), string({ maxLength: 8 })]);

export const manifestSchema = refine(
  object({
    manifest: number({ integer: true, minimum: 1, maximum: 1 }) as Schema<1>,
    id: identifier,
    name: string({ minLength: 1, maxLength: 64 }),
    version: string({ minLength: 1, maxLength: 64 }),
    description: optional(string({ maxLength: 500 })),
    aliases: array(identifier),
    extensions: array(string({ pattern: /^\.[A-Za-z0-9.+-]{1,16}$/ })),
    /** A TextMate grammar (D9), fetched by the page itself, before activation. */
    grammar: object({
      scopeName: string({ pattern: /^[A-Za-z0-9._-]+$/ }),
      path: packagePath,
      /** Scope names of grammars it embeds, which the host loads too. */
      embedded: optional(array(string({ pattern: /^[A-Za-z0-9._-]+$/ }))),
    }),
    editor: optional(
      object({
        comments: optional(
          object({ line: optional(string({ maxLength: 8 })), block: optional(bracketPair) }),
        ),
        brackets: optional(array(bracketPair)),
        indentUnit: optional(string({ pattern: /^( {1,8}|\t)$/ })),
        /**
         * Characters that belong to a word besides letters, digits and `_`
         * (Koka's `-'?`, OCaml's `'`): the word at the cursor, which
         * completion filters by, and word motions.
         */
        wordChars: optional(string({ maxLength: 16, pattern: /^[^\sA-Za-z0-9_]+$/ })),
        /** A CodeMirror LanguageSupport module that replaces the grammar in the editor. */
        module: optional(packagePath),
      }),
    ),
    workers: array(workerDecl, { maxItems: 8 }),
    outputs: array(outputDecl, { maxItems: 32 }),
    examples: array(
      object({
        name: string({ minLength: 1, maxLength: 100 }),
        path: packagePath,
        /** What the `run` output prints for it, as text: the conformance kit compares. */
        expected: optional(packagePath),
        /** The status `run` answers with: `ok` unless the example shows an error (default `ok`). */
        status: optional(oneOf(["ok", "error"] as const)),
      }),
    ),
    /** Custom renderers (D13): an item kind, and the module that draws it. */
    renderers: optional(array(object({ kind: customKind, module: packagePath }))),
    /** SPDX expression for the package's contents; the frame credits it. */
    license: string({ minLength: 1, maxLength: 200 }),
  }),
  (m) => {
    const ids = m.workers.map((w) => w.id);
    if (new Set(ids).size !== ids.length) return "two workers share an id";
    if (m.workers.length === 0) return "a package needs at least one worker";
    if (m.workers.filter((w) => w.serves.includes("lsp")).length > 1)
      return "at most one worker serves lsp";
    if (m.outputs.length > 0 && !m.workers.some((w) => w.serves.includes("outputs")))
      return "outputs are declared, but no worker serves them";
    const outputs = m.outputs.map((o) => o.id);
    if (new Set(outputs).size !== outputs.length) return "two outputs share an id";
    return undefined;
  },
);

export type Manifest = Infer<typeof manifestSchema>;

/** What the reader would download for a variant, compressed. */
export const downloadSize = (v: Variant): number =>
  v.files.reduce((sum, f) => sum + f.compressed, 0);
