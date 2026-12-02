/**
 * Text changes as a host exchanges them with a shared document (docs/plan.md
 * D37): each replaces `from`–`to` of the text before the change set with
 * `insert`. A set is sorted and its ranges do not overlap, as CodeMirror's
 * `ChangeSet.iterChanges` gives them (`fromA`, `toA`). Offsets count UTF-16
 * code units, as JavaScript strings and CodeMirror do.
 */

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

/** Throws a RangeError unless `changes` is a valid set for a text of `length`. */
export function checkChanges(changes: readonly TextChange[], length: number): void {
  if (!Array.isArray(changes)) throw new RangeError("changes: expected an array");
  let end = 0;
  changes.forEach((c, i) => {
    const ok =
      c !== null &&
      typeof c === "object" &&
      Number.isInteger(c.from) &&
      Number.isInteger(c.to) &&
      typeof c.insert === "string";
    if (!ok) throw new RangeError(`changes[${i}]: expected { from, to, insert }`);
    if (c.from < end || c.to < c.from || c.to > length)
      throw new RangeError(
        `changes[${i}]: ${c.from}–${c.to} is out of order, overlaps, or is past the end (${length})`,
      );
    end = c.to;
  });
}

/** The text after `changes`. */
export function applyTextChanges(text: string, changes: readonly TextChange[]): string {
  checkChanges(changes, text.length);
  let out = "";
  let at = 0;
  for (const c of changes) {
    out += text.slice(at, c.from) + c.insert;
    at = c.to;
  }
  return out + text.slice(at);
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/**
 * The smallest single change from `before` to `after`: the text between their
 * common prefix and suffix, never splitting a surrogate pair. None if equal.
 */
export function diffText(before: string, after: string): TextChange[] {
  if (before === after) return [];
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  if (start > 0 && isHighSurrogate(before.charCodeAt(start - 1))) start--;
  let end = 0;
  while (
    end < max - start &&
    before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end)
  )
    end++;
  if (end > 0 && isLowSurrogate(before.charCodeAt(before.length - end))) end--;
  return [{ from: start, to: before.length - end, insert: after.slice(start, after.length - end) }];
}
