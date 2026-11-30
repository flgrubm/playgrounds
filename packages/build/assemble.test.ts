import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { expand } from "./assemble.ts";

describe("expand", () => {
  it("leaves a plain path as it is, even if the file is missing", async () => {
    expect(await expand("/nowhere", "a/b.js")).toEqual(["a/b.js"]);
  });

  it("matches the star in the last segment, sorted, in a directory or at the root", async () => {
    const dir = await mkdtemp(join(tmpdir(), "assemble-"));
    await mkdir(join(dir, "app.assets"));
    await writeFile(join(dir, "app.assets", "code-b.wasm"), "");
    await writeFile(join(dir, "app.assets", "code-a.wasm"), "");
    await writeFile(join(dir, "app.assets", "code-a.map"), "");
    await writeFile(join(dir, "top.js"), "");
    expect(await expand(dir, "app.assets/code-*.wasm")).toEqual([
      "app.assets/code-a.wasm",
      "app.assets/code-b.wasm",
    ]);
    expect(await expand(dir, "*.js")).toEqual(["top.js"]);
  });

  it("fails when nothing matches", async () => {
    const dir = await mkdtemp(join(tmpdir(), "assemble-"));
    await expect(expand(dir, "*.wasm")).rejects.toThrow(/matches no file/);
  });
});
