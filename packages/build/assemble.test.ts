import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assemble, expand, MAX_FILE_BYTES, type ManifestSource, PART_BYTES } from "./assemble.ts";

const echo = join(import.meta.dirname, "../conformance/fixtures/echo");

/** The echo package with a `big.bin` of `size` bytes among its server's files, assembled. */
async function assembleWithBigFile(size: number) {
  const dir = await mkdtemp(join(tmpdir(), "assemble-"));
  await cp(echo, dir, { recursive: true });
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 4099) bytes[i] = i % 251;
  await writeFile(join(dir, "big.bin"), bytes);
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  source.workers[0]?.variants[0]?.files.push("big.bin");
  const manifest = await assemble(dir, source);
  const file = manifest.workers[0]?.variants[0]?.files.find((f) => f.path === "big.bin");
  return { dir, manifest, file };
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

describe("assemble's file size limit", () => {
  it("is 25 MiB, and parts are 24 MiB", () => {
    expect(MAX_FILE_BYTES).toBe(26_214_400);
    expect(PART_BYTES).toBe(25_165_824);
  });

  it("keeps a file of exactly 25 MiB whole", { timeout: 60_000 }, async () => {
    const { dir, file } = await assembleWithBigFile(MAX_FILE_BYTES);
    expect(file?.bytes).toBe(MAX_FILE_BYTES);
    expect(file).not.toHaveProperty("parts");
    expect((await stat(join(dir, "big.bin"))).size).toBe(MAX_FILE_BYTES);
  });

  it("splits a larger file into parts that join to it, and removes the original", {
    timeout: 120_000,
  }, async () => {
    const size = MAX_FILE_BYTES + 1;
    const { dir, manifest, file } = await assembleWithBigFile(size);
    expect(file?.bytes).toBe(size);
    expect(file?.parts?.map((p) => p.path)).toEqual(["big.bin.part0", "big.bin.part1"]);
    expect(file?.parts?.map((p) => p.bytes)).toEqual([PART_BYTES, size - PART_BYTES]);
    expect(file?.compressed).toBe(file?.parts?.reduce((n, p) => n + p.compressed, 0));
    await expect(stat(join(dir, "big.bin"))).rejects.toThrow();
    const chunks = [];
    for (const part of file?.parts ?? []) {
      const bytes = await readFile(join(dir, part.path));
      expect(bytes.byteLength).toBeLessThanOrEqual(MAX_FILE_BYTES);
      expect(sha256(bytes)).toBe(part.hash);
      chunks.push(bytes);
    }
    const whole = Buffer.concat(chunks);
    expect(whole.byteLength).toBe(size);
    expect(sha256(whole)).toBe(file?.hash);
    // The manifest on disk is the one returned.
    expect(JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"))).toEqual(manifest);
  });

  it("splits a file two variants share once", { timeout: 120_000 }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "assemble-"));
    await cp(echo, dir, { recursive: true });
    await writeFile(join(dir, "big.bin"), new Uint8Array(MAX_FILE_BYTES + 1));
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    const first = source.workers[0]?.variants[0];
    if (first) source.workers[0]?.variants.push(structuredClone(first));
    for (const v of source.workers[0]?.variants ?? []) v.files.push("big.bin");
    const manifest = await assemble(dir, source);
    const [a, b] = (manifest.workers[0]?.variants ?? []).map((v) =>
      v.files.find((f) => f.path === "big.bin"),
    );
    expect(a?.parts?.length).toBe(2);
    expect(b).toEqual(a);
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
