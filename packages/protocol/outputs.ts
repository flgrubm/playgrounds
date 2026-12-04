// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Outputs: the `playground/*` methods on a package's JSON-RPC connection,
 * beside LSP (docs/plan.md D4, approved by the author 2026-11-30).
 *
 * After rust-analyzer's extensions: methods under a prefix of their own,
 * negotiated through `experimental` capabilities at `initialize`. Not `$/`,
 * which LSP lets a receiver ignore. Items are typed by MIME-like kinds, as
 * Jupyter's `display_data` and VS Code's notebook output items are; the host
 * renders the kinds it knows and falls back to `text/plain`.
 *
 *   playground/produce   request    produce one output for a document
 *   playground/items     → host     items streamed while a produce runs
 *   playground/action    request    a button an item offers
 *   playground/release   notification  the host dropped items holding state
 *   playground/reset     request    forget sessions; the next run is fresh
 *   $/cancelRequest      notification  LSP's own, on produce and action
 */
import {
  array,
  boolean,
  type Infer,
  lazy,
  literal,
  number,
  object,
  oneOf,
  optional,
  refine,
  type Schema,
  string,
  union,
  unknown,
} from "./schema.ts";

export const METHODS = {
  produce: "playground/produce",
  items: "playground/items",
  progress: "playground/progress",
  action: "playground/action",
  release: "playground/release",
  reset: "playground/reset",
} as const;

/** The protocol's version: a breaking change takes `playground/v2/…`. */
export const PROTOCOL_VERSION = 1;

// LSP's shapes, the few the protocol carries.
export const position = object({
  line: number({ integer: true, minimum: 0 }),
  character: number({ integer: true, minimum: 0 }),
});
export const range = object({ start: position, end: position });
export type Range = Infer<typeof range>;

export const diagnostic = object({
  range,
  severity: optional(number({ integer: true, minimum: 1, maximum: 4 })),
  code: optional(union([string({ maxLength: 100 }), number({ integer: true })])),
  source: optional(string({ maxLength: 100 })),
  message: string(),
});
export type Diagnostic = Infer<typeof diagnostic>;

const outputId = string({ pattern: /^[a-z][a-z0-9-]{0,63}$/ });

export const TRIGGERS = ["run", "change", "demand"] as const;
export type Trigger = (typeof TRIGGERS)[number];

/** A package's own kind: `application/vnd.<package>.<name>+json`, drawn by its renderer. */
export const customKind = string({
  pattern: /^application\/vnd\.[a-z][a-z0-9-]*\.[a-z][a-z0-9.-]*\+json$/,
  maxLength: 128,
});

/** A tree item's node; its children are nodes again. */
const treeNode = (): Schema<Tree> =>
  object({
    label: string(),
    kind: optional(string({ maxLength: 64 })),
    range: optional(range),
    children: optional(array(tree)),
  }) as Schema<Tree>;
const tree: Schema<Tree> = lazy("Tree", treeNode);
export interface Tree {
  label: string;
  kind?: string;
  range?: Range;
  children?: Tree[];
}

/** Every kind a host may know, and its data's shape. */
export const KINDS = {
  "text/plain": string(),
  "text/x-ansi": object({ stream: oneOf(["stdout", "stderr"] as const), text: string() }),
  "application/vnd.playground.code+json": object({
    /** A package id or alias whose grammar colours it, or "text". */
    language: string({ maxLength: 64 }),
    text: string(),
    /** Output ranges and the source ranges they came from, both ways clickable. */
    mappings: optional(array(object({ from: range, to: range }))),
  }),
  "application/vnd.playground.tree+json": tree,
  "application/vnd.playground.graph+json": object({
    nodes: array(
      object({
        id: string({ maxLength: 256 }),
        label: string(),
        kind: optional(string({ maxLength: 64 })),
        range: optional(range),
      }),
    ),
    edges: array(
      object({
        from: string({ maxLength: 256 }),
        to: string({ maxLength: 256 }),
        label: optional(string()),
      }),
    ),
    layout: optional(oneOf(["layered", "tree", "force"] as const)),
  }),
  "application/vnd.playground.table+json": object({
    columns: array(string()),
    rows: array(array(union([string(), number(), boolean(), literal(null)]))),
  }),
  "application/vnd.playground.diagnostics+json": array(diagnostic),
  "application/vnd.playground.verdicts+json": array(
    object({ name: string(), ok: boolean(), message: optional(string()) }),
  ),
  "image/svg+xml": string(),
  /** Drawn only by a renderer the package declares, in a frame of its own (D13). */
  "text/html": string(),
} as const satisfies Record<string, Schema<unknown>>;

export type KnownKind = keyof typeof KINDS;
export type KindData<K extends KnownKind> = Infer<(typeof KINDS)[K]>;

export const kind = union([oneOf(Object.keys(KINDS) as KnownKind[]), customKind]);

export const outputDecl = refine(
  object({
    id: outputId,
    /** The tab's label. */
    title: string({ minLength: 1, maxLength: 64 }),
    /**
     * Run: on the Run button. Change: after a pause in typing. Demand: when
     * asked. At least one (docs/protocol.md §5.1 says what each does).
     */
    triggers: array(oneOf(TRIGGERS)),
    /** A demand output that works on the selection, or the cursor's position. */
    needs: optional(oneOf(["selection", "position"] as const)),
    /** The host's limit; then it cancels, and restarts the worker (D4). */
    timeoutMs: optional(number({ integer: true, minimum: 100, maximum: 600_000 })),
    /** The kinds its items may take. */
    kinds: array(kind),
    /**
     * Ids this output had before: a host that holds snapshots stored under
     * one of them maps them to this output (D67).
     */
    replaces: optional(array(outputId, { maxItems: 16 })),
  }),
  (o) => {
    if (o.triggers.length === 0) return "triggers is empty: an output needs at least one";
    if (o.needs !== undefined && !o.triggers.includes("demand"))
      return "needs belongs to a demand output: add demand to triggers";
    return undefined;
  },
);
export type OutputDecl = Infer<typeof outputDecl>;

/** The default timeouts: 5 s for a run, 2 s for a change. */
export const defaultTimeout = (o: OutputDecl, trigger: Trigger): number =>
  o.timeoutMs ?? (trigger === "change" ? 2_000 : 5_000);

export const action = object({
  id: string({ minLength: 1, maxLength: 64 }),
  title: string({ minLength: 1, maxLength: 100 }),
  args: optional(unknown()),
});

export const item = object({
  /** A later item with the same id replaces it (`op`). */
  id: optional(string({ maxLength: 256 })),
  op: optional(oneOf(["append", "replace", "clear"] as const)),
  kind,
  /** Fixed by the kind; checked by `checkItem`. */
  data: unknown(),
  /** Server-side state the item stands for; released by `playground/release`. */
  ref: optional(string({ maxLength: 256 })),
  /** Buttons that send `playground/action` for this item (a prover's "apply this rule"). */
  actions: optional(array(action, { maxItems: 64 })),
  /** The part of the document it came from. */
  source: optional(range),
});
export type Item = Infer<typeof item>;

/** An item whose data fits its kind; custom kinds pass, their renderer checks them. */
export function checkItem(value: unknown): Item | string {
  const issues: { path: string; message: string }[] = [];
  if (!item.check(value, "", issues))
    return issues.map((i) => `${i.path}: ${i.message}`).join("; ");
  const it = value as Item;
  if (it.op === "clear") return it;
  const schema = (KINDS as Record<string, Schema<unknown>>)[it.kind];
  try {
    if (schema && !schema.check(it.data, "data", issues))
      return issues.map((i) => `${i.path}: ${i.message}`).join("; ");
  } catch (error) {
    // A tree nested thousands deep overflows the validator's stack.
    if (error instanceof RangeError) return "data: nested too deeply";
    throw error;
  }
  return it;
}

/** A hidden file the page's author adds to a run, such as an exercise's tests. */
export const contextFile = object({
  name: string({ minLength: 1, maxLength: 256 }),
  text: string(),
  role: oneOf(["prelude", "setup", "tests"] as const),
});
export type ContextFile = Infer<typeof contextFile>;

export const produceParams = object({
  output: outputId,
  textDocument: object({ uri: string({ maxLength: 2048 }) }),
  trigger: oneOf(TRIGGERS),
  range: optional(range),
  context: optional(array(contextFile)),
  /** The page's parameters for this run (a seed, a count), passed through as given (D52). */
  args: optional(unknown()),
  /**
   * Where the reader's code starts in the document: the line (from 0) after the hidden setup
   * and prelude the host put before it (D49). Absent: the document is the code (D62).
   */
  firstLine: optional(number({ integer: true, minimum: 0 })),
});
export type ProduceParams = Infer<typeof produceParams>;

export const produceResult = object({
  status: oneOf(["ok", "error"] as const),
  /** Items not streamed before the response. */
  items: optional(array(item)),
});
export type ProduceResult = Infer<typeof produceResult>;

export const itemsParams = object({
  /** The id of the `produce` or `action` request these belong to. */
  request: union([number({ integer: true }), string({ maxLength: 256 })]),
  items: array(item),
});
export type ItemsParams = Infer<typeof itemsParams>;

/**
 * A step of a request begins (D57): the host's time limit then applies to
 * each step, and a timeout names the one that ran too long.
 */
export const progressParams = object({
  /** The id of the `produce` or `action` request. */
  request: union([number({ integer: true }), string({ maxLength: 256 })]),
  /** The step, as the reader would name it: "the phrase at line 3". */
  step: string({ minLength: 1, maxLength: 200 }),
});
export type ProgressParams = Infer<typeof progressParams>;

export const actionParams = object({
  output: outputId,
  textDocument: object({ uri: string({ maxLength: 2048 }) }),
  /** The id of the item that offered it. */
  item: string({ maxLength: 256 }),
  action: string({ minLength: 1, maxLength: 64 }),
  args: optional(unknown()),
});
export type ActionParams = Infer<typeof actionParams>;

export const releaseParams = object({ refs: array(string({ maxLength: 256 })) });

/** `initialize`'s `capabilities.experimental.playground`, from the host. */
export const clientCapability = object({
  version: literal(PROTOCOL_VERSION),
  kinds: array(kind),
});

/** `InitializeResult.capabilities.experimental.playground`, from the server. */
export const serverCapability = object({
  version: literal(PROTOCOL_VERSION),
  outputs: array(outputDecl),
});

/** The definitions `lazy` refers to, for the JSON Schema documents. */
export const DEFS: Record<string, Schema<unknown>> = { Tree: treeNode() };
