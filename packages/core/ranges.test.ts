import { describe, expect, it } from "vitest";
import { offsetIn, rangeHas } from "./ranges.ts";

const at = (line: number, character: number) => ({ line, character });

describe("ranges", () => {
  it("hold a position from their start to before their end", () => {
    const r = { start: at(1, 2), end: at(2, 0) };
    expect(rangeHas(r, at(1, 2))).toBe(true);
    expect(rangeHas(r, at(1, 99))).toBe(true);
    expect(rangeHas(r, at(2, 0))).toBe(false);
    expect(rangeHas(r, at(1, 1))).toBe(false);
    expect(rangeHas(r, at(0, 5))).toBe(false);
    // An empty range holds its one position.
    expect(rangeHas({ start: at(3, 4), end: at(3, 4) }, at(3, 4))).toBe(true);
    expect(rangeHas({ start: at(3, 4), end: at(3, 4) }, at(3, 5))).toBe(false);
  });

  it("give a position's offset in a text, clamped", () => {
    const text = "ab\ncde\n\nf";
    expect(offsetIn(text, at(0, 0))).toBe(0);
    expect(offsetIn(text, at(1, 2))).toBe(5);
    expect(offsetIn(text, at(1, 99))).toBe(6);
    expect(offsetIn(text, at(2, 0))).toBe(7);
    expect(offsetIn(text, at(3, 1))).toBe(9);
    expect(offsetIn(text, at(9, 0))).toBe(9);
  });
});
