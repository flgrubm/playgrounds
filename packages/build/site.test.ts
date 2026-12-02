import { chmod, mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { checkNames, precompress } from "./site.ts";

describe("a site's package names", () => {
  it("accept distinct ids and aliases, and a package's alias equal to its own id", () => {
    expect(() =>
      checkNames([
        { id: "ocaml", aliases: ["ml", "ocaml"] },
        { id: "koka", aliases: ["kk"] },
      ]),
    ).not.toThrow();
  });

  it("refuse an id twice, an alias twice, and an alias that is another's id", () => {
    expect(() =>
      checkNames([
        { id: "a", aliases: [] },
        { id: "a", aliases: [] },
      ]),
    ).toThrow("two packages with the id a");
    expect(() =>
      checkNames([
        { id: "a", aliases: ["x"] },
        { id: "b", aliases: ["x"] },
      ]),
    ).toThrow("x names two packages: a and b");
    expect(() =>
      checkNames([
        { id: "a", aliases: ["b"] },
        { id: "b", aliases: [] },
      ]),
    ).toThrow("b names two packages: a and b");
  });
});

describe("precompress", () => {
  it("writes a brotli sibling for each file a host would compress, and a part of one", async () => {
    const dir = await mkdtemp(join(tmpdir(), "site-"));
    const text = "let x = 1\n".repeat(500);
    await mkdir(join(dir, "packages", "p.0123"), { recursive: true });
    const files: Record<string, string> = {
      "index.json": `{"packages": []}${" ".repeat(400)}`,
      "packages/p.0123/server.js": text,
      "packages/p.0123/big.wasm.part0": text,
      // Stored gzipped by `assemble`: its extension is not one hosts compress.
      "packages/p.0123/cmis.bin": text,
      "packages/p.0123/cmis.bin.part0": text,
      "headers/_headers": text,
      // Brotli cannot shrink it: no sibling.
      "tiny.txt": "a",
    };
    await mkdir(join(dir, "headers"));
    for (const [path, content] of Object.entries(files)) await writeFile(join(dir, path), content);
    // Read-only, as a directory copied from the Nix store.
    await chmod(join(dir, "packages", "p.0123"), 0o555);

    // A trailing slash, as a base path gives one.
    expect(await precompress(`${dir}/`)).toEqual([
      "index.json",
      "packages/p.0123/big.wasm.part0",
      "packages/p.0123/server.js",
    ]);
    const br = await readFile(join(dir, "packages/p.0123/server.js.br"));
    expect(brotliDecompressSync(br).toString()).toBe(text);
    expect((await readdir(join(dir, "headers"))).sort()).toEqual(["_headers"]);
  });
});
