import { describe, expect, it } from "vitest";
import { prefixLayout, withPrefix } from "./prefix.ts";

describe("a playground's prefix", () => {
  it("puts the setup, then the prelude, before the code, each on its own lines", () => {
    expect(withPrefix({ setup: "s1\ns2", prelude: "p" }, "code")).toBe("s1\ns2\np\ncode");
    expect(prefixLayout({ setup: "s1\ns2", prelude: "p" })).toEqual({
      text: "s1\ns2\np\n",
      setupEnd: 6,
      end: 8,
      setupLines: 2,
      preludeLines: 1,
    });
  });

  it("leaves out an empty part, and is nothing without one", () => {
    expect(withPrefix({ prelude: "p" }, "c")).toBe("p\nc");
    expect(withPrefix({ setup: "", prelude: "" }, "c")).toBe("c");
    expect(withPrefix(undefined, "c")).toBe("c");
    expect(prefixLayout().end).toBe(0);
  });
});
