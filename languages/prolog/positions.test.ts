import { describe, expect, it } from "vitest";
import { between, fromOffset, position, range, splitLines } from "./positions.ts";

describe("positions", () => {
  it("counts a column in code points and answers UTF-16 units", () => {
    const lines = splitLines("a(\u{1F600}, b).\nc.");
    expect(position(lines, [0, 2])).toEqual({ line: 0, character: 2 });
    expect(position(lines, [0, 3])).toEqual({ line: 0, character: 4 });
    expect(position(lines, [0, 99])).toEqual({ line: 0, character: 9 });
  });

  it("slices a range across lines", () => {
    const lines = splitLines("p(X) :-\n    q(X),\n    r.\n");
    expect(between(lines, range(lines, [0, 0], [2, 6]))).toBe("p(X) :-\n    q(X),\n    r.");
  });

  it("turns an offset in code points into a position", () => {
    const lines = splitLines("ab\n\u{1F600}cd\n");
    expect(fromOffset(lines, 0)).toEqual({ line: 0, character: 0 });
    expect(fromOffset(lines, 3)).toEqual({ line: 1, character: 0 });
    expect(fromOffset(lines, 5)).toEqual({ line: 1, character: 3 });
  });
});
