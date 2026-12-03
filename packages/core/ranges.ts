/**
 * LSP ranges over a text (lines and UTF-16 columns, from 0), as the links
 * between an output and the document use them (docs/plan.md D39).
 */
import type { Range } from "../protocol/index.ts";

type Position = Range["start"];

const atOrBefore = (a: Position, b: Position) =>
  a.line < b.line || (a.line === b.line && a.character <= b.character);

/** Whether `p` lies in `r`: from its start, before its end (or at it, if `r` is empty). */
export function rangeHas(r: Range, p: Position): boolean {
  const empty = r.start.line === r.end.line && r.start.character === r.end.character;
  return atOrBefore(r.start, p) && (empty ? atOrBefore(p, r.end) : !atOrBefore(r.end, p));
}

/** The offset in `text` of a position, clamped to its line and to the text. */
export { offsetAt as offsetIn } from "../protocol/text.ts";

/**
 * Whether two ranges share a place: they overlap, or an empty one lies in
 * the other (D52). Linked outputs mark what overlaps the hovered range.
 */
export function rangesOverlap(a: Range, b: Range): boolean {
  const empty = (r: Range) => r.start.line === r.end.line && r.start.character === r.end.character;
  if (empty(a))
    return (
      rangeHas(b, a.start) ||
      (empty(b) && atOrBefore(a.start, b.start) && atOrBefore(b.start, a.start))
    );
  if (empty(b)) return rangeHas(a, b.start);
  return !atOrBefore(b.end, a.start) && !atOrBefore(a.end, b.start);
}
