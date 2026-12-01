import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assemble, expand, MAX_FILE_BYTES, type ManifestSource } from "./assemble.ts";

const echo = join(import.meta.dirname, "../conformance/fixtures/echo");

/** The echo package with a `big.bin` of `size` bytes among its server's files, assembled. */
async function assembleWithBigFile(size: number, oversize?: string[]) {
  const dir = await mkdtemp(join(tmpdir(), "assemble-"));
  await cp(echo, dir, { recursive: true });
  await writeFile(join(dir, "big.bin"), new Uint8Array(size));
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  source.workers[0]?.variants[0]?.files.push("big.bin");
  if (oversize) source.oversize = oversize;
  return assemble(dir, source);
}

describe("assemble's file size limit", () => {
  it("is 25 MiB", () => {
    expect(MAX_FILE_BYTES).toBe(26_214_400);
  });

  it("accepts a file of exactly 25 MiB", { timeout: 60_000 }, async () => {
    const manifest = await assembleWithBigFile(MAX_FILE_BYTES);
    const files = manifest.workers[0]?.variants[0]?.files ?? [];
    expect(files.find((f) => f.path === "big.bin")?.bytes).toBe(MAX_FILE_BYTES);
  });

  it("refuses a file one byte over, naming the file and its size", {
    timeout: 60_000,
  }, async () => {
    await expect(assembleWithBigFile(MAX_FILE_BYTES + 1)).rejects.toThrow(
      /big\.bin is 26214401 bytes \(25\.0 MiB\).*25 MiB.*Cloudflare/,
    );
  });
});

describe("assemble's oversize list", () => {
  it("allows a listed file over the limit, and keeps the list out of the manifest", {
    timeout: 60_000,
  }, async () => {
    const manifest = await assembleWithBigFile(MAX_FILE_BYTES + 1, ["big.bin"]);
    expect(manifest).not.toHaveProperty("oversize");
  });

  it("still refuses an unlisted file over the limit", { timeout: 60_000 }, async () => {
    await expect(assembleWithBigFile(MAX_FILE_BYTES + 1, ["other.bin"])).rejects.toThrow(
      /big\.bin is 26214401 bytes/,
    );
  });
});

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
