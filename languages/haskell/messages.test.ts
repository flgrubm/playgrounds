import { describe, expect, it } from "vitest";
import { diagnosticsOf, lineMessage, programError } from "./messages.ts";

const ERROR = JSON.stringify({
  version: "1.1",
  ghcVersion: "ghc-9.14",
  span: { file: "/tmp/Main.hs", start: { line: 3, column: 18 }, end: { line: 3, column: 19 } },
  severity: "Error",
  code: 39999,
  message: ["No instance for ‘Num String’", "In the expression: 1"],
  hints: [],
  reason: null,
});

describe("lineMessage", () => {
  it("reads GHC's JSON diagnostic", () => {
    expect(lineMessage(ERROR)).toEqual({
      severity: "error",
      code: 39999,
      message: "No instance for ‘Num String’\nIn the expression: 1",
      span: { startLine: 3, startColumn: 18, endLine: 3, endColumn: 19 },
    });
  });

  it("leaves other lines alone", () => {
    expect(lineMessage("user error (load returned Failed)")).toBeUndefined();
    expect(lineMessage('{"version": broken')).toBeUndefined();
  });
});

describe("diagnosticsOf", () => {
  it("turns 1-based spans into LSP ranges", () => {
    const parsed = lineMessage(ERROR);
    if (!parsed) throw new Error("not parsed");
    const [d] = diagnosticsOf([parsed], "a\nb\nmain = putStrLn (1 + 1)\n");
    expect(d?.range).toEqual({
      start: { line: 2, character: 17 },
      end: { line: 2, character: 18 },
    });
    expect(d?.severity).toBe(1);
    expect(d?.code).toBe("GHC-39999");
  });

  it("marks the word at an empty span, and line 1 for no span", () => {
    const [a, b] = diagnosticsOf(
      [
        {
          severity: "warning",
          message: "w",
          span: { startLine: 1, startColumn: 3, endLine: 1, endColumn: 3 },
        },
        { severity: "error", message: "no main" },
      ],
      "x foo bar\n",
    );
    expect(a?.range.end.character).toBe(5);
    expect(a?.severity).toBe(2);
    expect(b?.range.start).toEqual({ line: 0, character: 0 });
  });
});

describe("programError", () => {
  it("unwraps GHC's panic report of an uncaught exception", () => {
    const panic =
      "panic! (the 'impossible' happened)\n  GHC version 9.14.0.20251031:\n\tboom\n\nHasCallStack backtrace:\n  error, called at x\n\n\nPlease report this as a GHC bug:  https://www.haskell.org/ghc/reportabug\n";
    expect(programError(panic)).toBe("boom\n\nHasCallStack backtrace:\n  error, called at x");
  });

  it("keeps any other text", () => {
    expect(programError("hello\n")).toBe("hello\n");
  });
});
