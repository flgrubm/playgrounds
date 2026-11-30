import { describe, expect, it } from "vitest";
import { decodeTokens } from "./semantic-tokens.ts";

describe("semantic tokens", () => {
  it("decodes LSP's relative encoding into classes", () => {
    const legend = { tokenTypes: ["type", "parameter", "unknownThing"] };
    // line 0 col 4 len 3 type; same line col 10 len 1 parameter; line 2 col 2 len 5 unknown
    const data = [0, 4, 3, 0, 0, 0, 6, 1, 1, 0, 2, 2, 5, 2, 0];
    expect(decodeTokens(data, legend)).toEqual([
      { line: 0, character: 4, length: 3, className: "pg-t-type" },
      { line: 0, character: 10, length: 1, className: "pg-t-parameter" },
    ]);
  });

  it("ignores a truncated group", () => {
    expect(decodeTokens([0, 1, 2], { tokenTypes: ["type"] })).toEqual([]);
  });
});
