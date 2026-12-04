import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { API, implemented, manifest, markdown } from "./api.ts";

const root = join(import.meta.dirname, "..", "..");
const sorted = (names: string[]) => [...names].sort();

describe("the elements' documented API", () => {
  for (const element of API) {
    test(`${element.tag} documents what it implements, and nothing else`, () => {
      const real = implemented(element.tag);
      expect(sorted(element.attributes.map((a) => a.name))).toEqual(sorted(real.attributes));
      expect(sorted(element.properties.map((p) => p.name))).toEqual(sorted(real.properties));
      expect(sorted(element.methods.map((p) => p.name))).toEqual(sorted(real.methods));
    });
  }

  test("docs/elements.md is what api.ts generates", () => {
    expect(readFileSync(join(root, "docs/elements.md"), "utf8")).toBe(markdown());
  });

  test("custom-elements.json is what api.ts generates", () => {
    const text = readFileSync(join(root, "packages/element/custom-elements.json"), "utf8");
    expect(text).toBe(`${JSON.stringify(manifest(), null, 2)}\n`);
  });
});
