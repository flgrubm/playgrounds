import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { fallback, TOKENS } from "./tokens.ts";
import { sameCss, withDefaults, withReference } from "./tokens-gen.ts";

const root = join(import.meta.dirname, "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

describe("tokens", () => {
  test("playground.css holds the generated defaults", () => {
    const css = read("packages/solid/playground.css");
    expect(sameCss(withDefaults(css), css)).toBe(true);
  });

  test("docs/styling.md holds the generated table", () => {
    const md = read("docs/styling.md");
    expect(withReference(md)).toBe(md);
  });

  test("every token the stylesheet reads has a default", () => {
    const css = read("packages/solid/playground.css");
    const known = new Set(TOKENS.map((t) => t.name));
    for (const [, name] of css.matchAll(/var\(--pg-([a-z0-9-]+),/g))
      if (!/^(x|red|orange|yellow|green|cyan|blue|purple)$/.test(name as string))
        expect(known.has(name as string), name).toBe(true);
  });

  test("a fallback chain ends in the plain value", () => {
    expect(fallback("surface")).toBe(
      "var(--pg-surface, var(--pgd-surface, light-dark(#ffffff, #1e2127)))",
    );
    expect(fallback("unknown")).toBe("var(--pg-unknown, var(--pgd-unknown, inherit))");
  });
});
