// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { parseAnsi } from "./ansi.ts";
import { applyItems, releasedRefs } from "./items.ts";

describe("items", () => {
  it("appends, replaces by id, and clears by id", () => {
    const a = { kind: "text/plain", data: "a", id: "p" };
    const b = { kind: "text/plain", data: "b" };
    const shown = applyItems([], [a, b, { kind: "text/plain", data: "A", id: "p", op: "replace" }]);
    expect(shown.map((i) => i.data)).toEqual(["A", "b"]);
    expect(applyItems(shown, [{ kind: "text/plain", data: null, id: "p", op: "clear" }])).toEqual([
      b,
    ]);
    // A replace of an id not shown appends.
    expect(
      applyItems([], [{ kind: "text/plain", data: "x", id: "q", op: "replace" }]),
    ).toHaveLength(1);
  });

  it("finds the refs no longer shown", () => {
    const before = [
      { kind: "text/plain", data: "", ref: "r1" },
      { kind: "text/plain", data: "", ref: "r2" },
    ];
    expect(releasedRefs(before, [before[1] as (typeof before)[number]])).toEqual(["r1"]);
  });
});

describe("ANSI", () => {
  it("turns SGR codes into classes and drops other escapes", () => {
    expect(parseAnsi("plain \u001b[1;31mbold red\u001b[0m \u001b[2Kafter")).toEqual([
      { text: "plain ", classes: "" },
      { text: "bold red", classes: "pg-ansi-fg-1 pg-ansi-bold" },
      { text: " after", classes: "" },
    ]);
  });

  it("knows bright colours, backgrounds and resets of one attribute", () => {
    expect(parseAnsi("\u001b[94;42mx\u001b[39my\u001b[49mz")).toEqual([
      { text: "x", classes: "pg-ansi-fg-12 pg-ansi-bg-2" },
      { text: "y", classes: "pg-ansi-bg-2" },
      { text: "z", classes: "" },
    ]);
  });

  it("skips 256-colour and true-colour codes, and OSC titles", () => {
    expect(parseAnsi("\u001b]0;title\u0007\u001b[38;5;196;1mred\u001b[38;2;1;2;3mx")).toEqual([
      { text: "redx", classes: "pg-ansi-bold" },
    ]);
  });
});
