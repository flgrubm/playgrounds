import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { guardDynamicImports, importsOf, sri, writeChunkTable } from "./chunks.ts";
import { catalogueOf } from "./loader.ts";

const dir = () => mkdtempSync(join(tmpdir(), "chunks-"));

describe("the chunk graph", () => {
  it("tells static imports from dynamic ones", () => {
    const source =
      'import { a } from "./a-1.js";import "./b-2.js";export { c } from "./c-3.js";const x = () => import("./lazy-4.js");';
    expect(importsOf(source)).toEqual({
      static: ["./a-1.js", "./b-2.js", "./c-3.js"],
      dynamic: ["./lazy-4.js"],
    });
  });

  it("writes each module's SHA-384 and static imports, nothing else", () => {
    const d = dir();
    writeFileSync(join(d, "leaf.js"), "export const a = 1;\n");
    writeFileSync(join(d, "main.js"), 'import { a } from "./leaf.js";\nexport default a;\n');
    writeFileSync(join(d, "x.css"), "a{}");
    const table = writeChunkTable(d);
    expect(Object.keys(table.chunks)).toEqual(["leaf.js", "main.js"]);
    expect(table.chunks["main.js"]?.imports).toEqual(["leaf.js"]);
    expect(table.chunks["leaf.js"]?.hash).toBe(sri("export const a = 1;\n"));
    expect(JSON.parse(readFileSync(join(d, "chunks.json"), "utf8"))).toEqual(table);
  });

  it("wraps each lazy import in the guard once, leaving static imports alone", () => {
    const d = dir();
    const source = 'import "./s.js";\nconst go = () => import("./lazy.js");\n';
    writeFileSync(join(d, "m.js"), source);
    expect(guardDynamicImports(d)).toEqual(["m.js"]);
    const guarded = readFileSync(join(d, "m.js"), "utf8");
    expect(guarded).toContain('Symbol.for("code-playgrounds.guard")');
    expect(guarded).toContain('.then(() => import("./lazy.js"))');
    expect(guarded.startsWith('import "./s.js";')).toBe(true);
    // The rewritten module still lists the lazy chunk as dynamic, never as static.
    expect(importsOf(guarded).static).toEqual(["./s.js"]);
    expect(guardDynamicImports(d)).toEqual([]);
    expect(readFileSync(join(d, "m.js"), "utf8")).toBe(guarded);
  });
});

describe("a message catalogue file", () => {
  it("is read as text, never run", () => {
    expect(catalogueOf('export default {"$lang":"de","run":"Ausführen"};\n')).toEqual({
      $lang: "de",
      run: "Ausführen",
    });
  });
});
