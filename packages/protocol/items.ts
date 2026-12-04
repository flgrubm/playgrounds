// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * An output's items as the host shows them (docs/protocol.md §5.3): an item
 * appends, unless it names an `id` already shown with `op: "replace"` (it
 * takes that place) or `op: "clear"` (that item goes). Shared by the UI and
 * the conformance kit, so both read a stream the same way.
 */
import { parseAnsi } from "./ansi.ts";
import type { Id } from "./jsonrpc.ts";
import { checkItem, type Diagnostic, type Item, type KindData, type Tree } from "./outputs.ts";

/**
 * The request and the raw items of a `playground/items` notification's
 * params, or undefined if they are not that shape. The items are not yet
 * checked (`checkItem`).
 */
export function streamedItems(params: unknown): { request: Id; items: unknown[] } | undefined {
  if (typeof params !== "object" || params === null) return undefined;
  const { request, items } = params as { request?: unknown; items?: unknown };
  if (typeof request !== "number" && typeof request !== "string") return undefined;
  return Array.isArray(items) ? { request, items } : undefined;
}

/** The items shown after applying `incoming` to `shown`, as a new array. */
export function applyItems(shown: readonly Item[], incoming: readonly Item[]): Item[] {
  const out = [...shown];
  for (const item of incoming) {
    const at = item.id === undefined ? -1 : out.findIndex((s) => s.id === item.id);
    if (item.op === "clear") {
      if (at >= 0) out.splice(at, 1);
    } else if (item.op === "replace" && at >= 0) out[at] = item;
    else out.push(item);
  }
  return out;
}

/** The `ref`s of items no longer shown, for `playground/release`. */
export function releasedRefs(before: readonly Item[], after: readonly Item[]): string[] {
  const kept = new Set(after.flatMap((i) => (i.ref === undefined ? [] : [i.ref])));
  return before.flatMap((i) => (i.ref !== undefined && !kept.has(i.ref) ? [i.ref] : []));
}

/** What `validateItems` found wrong, where. */
export interface ItemIssue {
  /** `items[3]`, or `items[3].data.rows`. */
  path: string;
  message: string;
}

export type ItemsCheck =
  | { ok: true; items: Item[]; errors: [] }
  | { ok: false; items: Item[]; errors: ItemIssue[] };

/**
 * Checks untrusted items as a host does (`checkItem`): each item's shape and
 * its data against its kind. `items` holds the valid ones, in order; `errors`
 * names each invalid one, which is dropped.
 */
export function validateItems(value: unknown, path = "items"): ItemsCheck {
  if (!Array.isArray(value))
    return { ok: false, items: [], errors: [{ path, message: "expected an array" }] };
  const items: Item[] = [];
  const errors: ItemIssue[] = [];
  value.forEach((raw: unknown, i) => {
    const checked = checkItem(raw);
    if (typeof checked === "string") errors.push({ path: `${path}[${i}]`, message: checked });
    else items.push(checked);
  });
  return errors.length === 0 ? { ok: true, items, errors: [] } : { ok: false, items, errors };
}

const SEVERITY = ["", "error", "warning", "info", "hint"] as const;

/** A line of text, ended by a line break. */
const line = (text: string) => (text.endsWith("\n") ? text : `${text}\n`);

/** One item as text (docs/protocol.md §5.3, "How items print"). */
function printed(item: Item): string {
  switch (item.kind) {
    case "text/plain":
      return String(item.data);
    case "text/x-ansi":
      return parseAnsi((item.data as KindData<"text/x-ansi">).text)
        .map((run) => run.text)
        .join("");
    case "application/vnd.playground.code+json":
      return line((item.data as KindData<"application/vnd.playground.code+json">).text);
    case "application/vnd.playground.table+json": {
      const { columns, rows } = item.data as KindData<"application/vnd.playground.table+json">;
      const cell = (c: unknown) => (c === null ? "" : String(c));
      return [columns, ...rows].map((row) => `${row.map(cell).join("\t")}\n`).join("");
    }
    case "application/vnd.playground.tree+json": {
      const walk = (node: Tree, depth: number): string =>
        `${"  ".repeat(depth)}${node.label}\n${(node.children ?? []).map((c) => walk(c, depth + 1)).join("")}`;
      return walk(item.data as Tree, 0);
    }
    case "application/vnd.playground.graph+json": {
      const { nodes, edges } = item.data as KindData<"application/vnd.playground.graph+json">;
      const label = new Map(nodes.map((n) => [n.id, n.label]));
      const named = (id: string) => label.get(id) ?? id;
      const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
      return [
        ...edges.map((e) => `${named(e.from)} -> ${named(e.to)}${e.label ? ` ${e.label}` : ""}\n`),
        ...nodes.filter((n) => !linked.has(n.id)).map((n) => `${n.label}\n`),
      ].join("");
    }
    case "application/vnd.playground.diagnostics+json":
      return (item.data as Diagnostic[])
        .map(
          (d) =>
            `${d.range.start.line + 1}:${d.range.start.character + 1} ${SEVERITY[d.severity ?? 1]}: ${d.message}\n`,
        )
        .join("");
    case "application/vnd.playground.verdicts+json":
      return (item.data as KindData<"application/vnd.playground.verdicts+json">)
        .map((v) =>
          v.ok ? `ok ${v.name}\n` : `FAIL ${v.name}${v.message ? `: ${v.message}` : ""}\n`,
        )
        .join("");
    default:
      // An image, HTML, or a package's own kind: no text form.
      return "";
  }
}

/**
 * The text form of an output's items, with their ops applied: the form the
 * conformance kit compares against `expectedOutputs`, and a server may keep
 * for search or logs. Text and ANSI (escapes removed) print as given; every
 * other kind prints whole lines (docs/protocol.md §5.3).
 */
export function itemsToText(items: readonly Item[]): string {
  return applyItems([], items).map(printed).join("");
}
