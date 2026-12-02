/**
 * Positions. SWI-Prolog counts a line from 1 and a column in characters (code
 * points); `runner.pl` answers `[line, column]` with the line from 0. The
 * protocol counts UTF-16 code units, which differ only past the Basic
 * Multilingual Plane.
 */

/** `[line, column]`: 0-based line, column in code points. */
export type Spot = [number, number];

export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export function splitLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

/** The UTF-16 position of a spot; a column past the line's end is its end. */
export function position(lines: string[], [line, column]: Spot): Position {
  const text = lines[line] ?? "";
  if (column <= 0) return { line, character: 0 };
  let units = 0;
  let points = 0;
  for (const point of text) {
    if (points === column) break;
    units += point.length;
    points += 1;
  }
  return { line, character: units };
}

export function range(lines: string[], start: Spot, end: Spot): Range {
  return { start: position(lines, start), end: position(lines, end) };
}

/** The text between two positions, lines joined by `\n`. */
export function between(lines: string[], { start, end }: Range): string {
  if (start.line === end.line)
    return (lines[start.line] ?? "").slice(start.character, end.character);
  return [
    (lines[start.line] ?? "").slice(start.character),
    ...lines.slice(start.line + 1, end.line),
    (lines[end.line] ?? "").slice(0, end.character),
  ].join("\n");
}

/** The position of a character offset (in code points) into the text, lines joined by `\n`. */
export function fromOffset(lines: string[], offset: number): Position {
  let rest = offset;
  for (let line = 0; line < lines.length; line++) {
    const length = Array.from(lines[line] ?? "").length;
    if (rest <= length) return position(lines, [line, rest]);
    rest -= length + 1;
  }
  const last = Math.max(0, lines.length - 1);
  return { line: last, character: (lines[last] ?? "").length };
}
