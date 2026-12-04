// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Document text under LSP's content changes: what a server and the host
 * both keep (docs/protocol.md §4.2). Positions count UTF-16 code units,
 * LSP's default encoding.
 */
export interface Position {
  line: number;
  character: number;
}
type Pos = Position;

/** The text after LSP content changes (full or ranged, UTF-16 positions as LSP's default). */
export function applyChanges(
  text: string,
  changes: readonly { text: string; range?: { start: Pos; end: Pos } }[],
): string {
  let result = text;
  for (const change of changes) {
    if (!change.range) {
      result = change.text;
      continue;
    }
    const start = offsetAt(result, change.range.start);
    const end = offsetAt(result, change.range.end);
    result = result.slice(0, start) + change.text + result.slice(end);
  }
  return result;
}
/** The offset in `text` of a position, clamped to its line and to the text. */
export function offsetAt(text: string, pos: Pos): number {
  let offset = 0;
  for (let line = 0; line < pos.line; line++) {
    const next = text.indexOf("\n", offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  const lineEnd = text.indexOf("\n", offset);
  return Math.min(offset + Math.max(0, pos.character), lineEnd < 0 ? text.length : lineEnd);
}
