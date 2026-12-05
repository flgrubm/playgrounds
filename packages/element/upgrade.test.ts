import { describe, expect, test } from "vitest";
import { plainMarkers } from "./upgrade.ts";

describe("plainMarkers", () => {
  test("keeps line marks, typed marks, labels and plain text", () => {
    const text = '{3,5-7} ins={3} del={2} {"A":6-10} "console" \'two words\'';
    expect(plainMarkers(text)).toBe(text);
  });

  test("drops a regular expression, bare or typed", () => {
    expect(plainMarkers("{1} /\\d+/ {2}")).toBe("{1} {2}");
    expect(plainMarkers('ins=/a+/i "x" /(a+)+$/')).toBe('"x"');
    expect(plainMarkers("/a\\/b/g")).toBe("");
  });

  test("keeps a slash inside a quoted text", () => {
    expect(plainMarkers('"a/b" {1}')).toBe('"a/b" {1}');
  });

  test("drops what it does not understand, and an unclosed group or string", () => {
    expect(plainMarkers("{1} garbage {2")).toBe("{1}");
    expect(plainMarkers('"open {1}')).toBe("{1}");
    expect(plainMarkers("x=y")).toBe("");
  });

  test("is bounded", () => {
    expect(plainMarkers("{1} ".repeat(5000)).length).toBeLessThanOrEqual(1000);
  });
});
