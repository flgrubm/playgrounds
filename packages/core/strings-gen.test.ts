import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { type Catalogue, checkCatalogue, messageKeys } from "../protocol/messages.ts";
import { notes, withStrings } from "./strings-gen.ts";

const root = join(import.meta.dirname, "..", "..");

describe("the strings table", () => {
  test("docs/styling.md holds the generated table", () => {
    const md = readFileSync(join(root, "docs/styling.md"), "utf8");
    expect(withStrings(md)).toBe(md);
  });

  test("every key has a note for translators", () => {
    const found = notes();
    for (const key of messageKeys) expect(found[key], key).toBeTruthy();
  });
});

describe("the shipped catalogues (packages/locales)", () => {
  const dir = join(root, "packages/locales");
  const files = (() => {
    try {
      return readdirSync(dir).filter((f) => f.endsWith(".json"));
    } catch {
      return [];
    }
  })();

  test("each has every key, the same placeholders, and its file name as its language", () => {
    for (const file of files) {
      const catalogue = JSON.parse(readFileSync(join(dir, file), "utf8")) as Catalogue;
      expect(checkCatalogue(catalogue, { complete: true }), file).toEqual([]);
      expect(catalogue.$lang, file).toBe(file.slice(0, -5));
    }
  });
});
