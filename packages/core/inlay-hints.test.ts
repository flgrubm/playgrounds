import { describe, expect, it } from "vitest";
import { hintText } from "./inlay-hints.ts";

describe("inlay hints (D62)", () => {
  it("show a label, or its parts joined, with its padding", () => {
    expect(hintText({ position: { line: 0, character: 5 }, label: ": int" })).toBe(": int");
    expect(
      hintText({
        position: { line: 0, character: 5 },
        label: [{ value: ": " }, { value: "int list" }],
        paddingLeft: true,
      }),
    ).toBe(" : int list");
  });
});
