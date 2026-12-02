/**
 * An output's items as the host shows them (docs/protocol.md §5.3): an item
 * appends, unless it names an `id` already shown with `op: "replace"` (it
 * takes that place) or `op: "clear"` (that item goes). Shared by the UI and
 * the conformance kit, so both read a stream the same way.
 */
import type { Id, Item } from "../protocol/index.ts";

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
