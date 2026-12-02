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
export function offsetIn(text: string, p: Position): number {
  let start = 0;
  for (let line = 0; line < p.line; line++) {
    const next = text.indexOf("\n", start);
    if (next < 0) return text.length;
    start = next + 1;
  }
  const end = text.indexOf("\n", start);
  return Math.min(start + Math.max(0, p.character), end < 0 ? text.length : end);
}
