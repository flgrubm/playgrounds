import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { EDITOR_PART_NAMES } from "../core/editor.ts";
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

  test("the documented parts are the ones the markup names, and nothing else", () => {
    const files = [
      "packages/solid/Playground.tsx",
      // One file per toolbar item (D81).
      ...readdirSync(join(root, "packages/solid/toolbar"))
        .filter((f) => f.endsWith(".tsx"))
        .map((f) => `packages/solid/toolbar/${f}`),
      "packages/solid/PlaygroundOutput.tsx",
      "packages/solid/PlaygroundItems.tsx",
      "packages/solid/items.tsx",
      "packages/element/output.tsx",
    ];
    const used = new Set<string>(EDITOR_PART_NAMES);
    // The editor's own host is the `editor` part of the Solid markup.
    for (const file of files)
      for (const [, names] of readFileSync(join(root, file), "utf8").matchAll(/part="([^"]+)"/g))
        for (const name of (names as string).split(/\s+/)) used.add(name);
    const documented = new Set(API.flatMap((e) => e.parts.map((p) => p.name)));
    expect(sorted([...documented])).toEqual(sorted([...used]));
    for (const e of API) expect(e.parts.map((p) => p.name)).toContain("root");
  });

  test("the manifest lists every part and every token", () => {
    const text = JSON.stringify(manifest());
    for (const e of API) for (const p of e.parts) expect(text).toContain(`"name":"${p.name}"`);
    expect(text).toContain('"cssProperties"');
    expect(text).toContain('"--pg-pad"');
  });

  test("docs/elements.md is what api.ts generates", () => {
    expect(readFileSync(join(root, "docs/elements.md"), "utf8")).toBe(markdown());
  });

  test("custom-elements.json is what api.ts generates", () => {
    const text = readFileSync(join(root, "packages/element/custom-elements.json"), "utf8");
    expect(text).toBe(`${JSON.stringify(manifest(), null, 2)}\n`);
  });
});
