import { describe, expect, test } from "vitest";
import { locate, syntaxRange, tidyListing, tidyTraceback } from "./messages.ts";

describe("error messages", () => {
  test("a message names its line, 0-based", () => {
    expect(locate("main.lua:3: unexpected symbol near '='")).toEqual({
      line: 2,
      message: "unexpected symbol near '='",
    });
    expect(locate("main.lua:2: boom\nstack traceback:\n\t[C]: in ?")?.message).toBe("boom");
    expect(locate("not enough memory")).toBeUndefined();
  });

  test("a token that occurs once on its line is the range", () => {
    const text = "local x = 1\nx = = 2\nlocal y = 3";
    expect(syntaxRange(text, { line: 1, message: "unexpected symbol near '='" })).toEqual({
      start: { line: 1, character: 0 },
      end: { line: 1, character: 7 },
    });
    const once = "if x then\n  y = 3 4\nend";
    expect(syntaxRange(once, { line: 1, message: "'end' expected near '4'" })).toEqual({
      start: { line: 1, character: 8 },
      end: { line: 1, character: 9 },
    });
  });

  test("the end of the text is the last line with code", () => {
    const text = "for i = 1, 3 do\n  print(i)\n";
    expect(
      syntaxRange(text, {
        line: 2,
        message: "'end' expected (to close 'for' at line 1) near <eof>",
      }),
    ).toEqual({ start: { line: 1, character: 2 }, end: { line: 1, character: 10 } });
  });

  test("a traceback loses the host's frames", () => {
    const raw =
      "main.lua:1: os.exit is not available here\nstack traceback:\n\t[C]: in upvalue 'error'\n\tprelude:42: in field 'exit'\n\tmain.lua:1: in main chunk\n\t[C]: in ?";
    expect(tidyTraceback(raw)).toBe(
      "main.lua:1: os.exit is not available here\nstack traceback:\n\t[C]: in upvalue 'error'\n\tmain.lua:1: in main chunk",
    );
  });
});

describe("a bytecode listing", () => {
  const raw =
    "\nmain <main.lua:0,0> (2 instructions at 0x10a8e8)\n0+ params\n\t1\t[1]\tVARARGPREP\t0\n\t2\t[3]\tRETURN   \t0 1 1\nconstants (0) for 0x10a8e8:\n";
  const listing = tidyListing(raw);

  test("has no addresses", () => {
    expect(listing.text).not.toMatch(/0x/);
    expect(listing.text.startsWith("main <main.lua:0,0> (2 instructions)")).toBe(true);
  });

  test("links each instruction to its source line", () => {
    expect(listing.lines).toEqual([
      { line: 2, source: 0 },
      { line: 3, source: 2 },
    ]);
  });
});
