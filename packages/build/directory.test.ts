import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateHeadersData } from "../headers/index.ts";
import { blobName, type DirectoryIndex, type Manifest, validateIndex } from "../protocol/index.ts";
import { echoDirectory, echoPackage, fakeFrames } from "./fixtures.ts";
import { assembleSite } from "./site.ts";

const read = (path: string) => readFile(path, "utf8");

describe("a playgrounds directory", () => {
  it("stores worker files once under blobs/, and describes the packages in index.json", async () => {
    const dir = await echoDirectory({ version: "1.2.3" });
    const index = validateIndex(JSON.parse(await read(join(dir, "index.json"))));
    expect(index).toMatchObject({ playgrounds: 2, version: "1.2.3", blobs: "blobs/" });
    expect(index.frames.plain).toMatch(/^frame\/plain\//);
    expect(index.headers).toBeUndefined();
    const entry = index.packages[0];
    expect(entry).toMatchObject({
      id: "echo",
      name: "Echo",
      path: expect.stringMatching(/^packages\/echo\.[0-9a-f]{12}\/$/),
    });
    expect(entry?.outputs[0]).toMatchObject({ id: "run", triggers: expect.any(Array) });
    expect(entry?.variants[0]).toMatchObject({ runtime: "js", probes: [] });
    expect(entry?.variants[0]?.runBytes).toBe(entry?.variants[0]?.bytes);

    const path = join(dir, entry?.path ?? "");
    const manifest = JSON.parse(await read(join(path, "manifest.json"))) as Manifest;
    const files = manifest.workers.flatMap((w) => w.variants.flatMap((v) => v.files));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const blob = join(dir, "blobs", blobName(file.hash, file.path));
      expect(
        createHash("sha256")
          .update(await readFile(blob))
          .digest("hex"),
      ).toBe(file.hash);
      // Not in the package's directory any more.
      await expect(stat(join(path, file.path))).rejects.toThrow();
    }
    // The package keeps what is not a worker file.
    expect((await stat(join(path, "echo.tmLanguage.json"))).isFile()).toBe(true);
  });

  it("writes headers.json always, and header files only for a base", async () => {
    const plain = await echoDirectory();
    const data = validateHeadersData(JSON.parse(await read(join(plain, "headers.json"))));
    expect(data.rules).toHaveLength(8);
    await expect(stat(join(plain, "headers"))).rejects.toThrow();
    const based = await echoDirectory({ base: "chat/playgrounds" });
    const index = JSON.parse(await read(join(based, "index.json"))) as DirectoryIndex;
    expect(index.headers).toEqual({ base: "/chat/playgrounds/" });
    expect(await read(join(based, "headers", "_headers"))).toContain(
      "/chat/playgrounds/frame/wasm/*\n",
    );
  });

  it("refuses a package whose file is not the one its manifest lists", async () => {
    const pkg = await echoPackage();
    await writeFile(join(pkg, "server.js"), "// changed");
    const out = await mkdtemp(join(tmpdir(), "bad-"));
    await expect(
      assembleSite({ out, frames: await fakeFrames(), packages: [pkg] }),
    ).rejects.toThrow(/server\.js is not the file the manifest lists/);
  });

  it("shares a blob between two packages with the same files", async () => {
    const one = await echoPackage();
    const two = await echoPackage((source) => {
      source.id = "echo-two";
    });
    const out = await mkdtemp(join(tmpdir(), "two-"));
    await assembleSite({ out, frames: await fakeFrames(), packages: [one, two] });
    const blobs = await readdir(join(out, "blobs"));
    expect(blobs).toHaveLength(2);
  });
});
