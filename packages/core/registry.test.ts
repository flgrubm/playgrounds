import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Registry } from "./registry.ts";

afterEach(() => vi.unstubAllGlobals());

describe("the registry", () => {
  it("asks again for the index after a failed fetch, and not after a good one", async () => {
    const calls: string[] = [];
    let failing = true;
    vi.stubGlobal("fetch", async (url: URL) => {
      calls.push(url.pathname);
      return failing
        ? new Response("", { status: 503 })
        : Response.json({ packages: [{ id: "toy", aliases: ["t"], path: "toy" }] });
    });
    const registry = new Registry("https://example.test/pg/");
    await expect(registry.find("t")).rejects.toThrow(/HTTP 503/);
    failing = false;
    expect(await registry.find("t")).toMatchObject({ id: "toy" });
    expect(await registry.find("toy")).toMatchObject({ id: "toy" });
    expect(calls).toEqual(["/pg/index.json", "/pg/index.json"]);
  });

  it("asks again for the index, with the frame documents, after a failed fetch", async () => {
    let failing = true;
    vi.stubGlobal("fetch", async () =>
      failing
        ? new Response("", { status: 500 })
        : Response.json({ packages: [], frames: { render: "frame/render/abc.html" } }),
    );
    const registry = new Registry("https://example.test/pg/");
    await expect(registry.rendererFrame()).rejects.toThrow(/HTTP 500/);
    failing = false;
    expect(await registry.rendererFrame()).toBe("https://example.test/pg/frame/render/abc.html");
  });

  it("loads a grammar whose sha256 the manifest gives, and refuses one that differs (D51)", async () => {
    serve(grammar);
    expect((await new Registry("https://example.test/pg/").language("toy")).grammar).toBe("toy");
    serve(grammar.replace("toy", "evil"));
    await expect(new Registry("https://example.test/pg/").language("toy")).rejects.toThrow(
      /g\.json: its sha256 differs/,
    );
  });

  it("stops and drops an engine nobody holds, after the grace period (D63)", async () => {
    serve(grammar);
    const registry = new Registry("https://example.test/pg/", { releaseAfterMs: 20 });
    const first = await registry.language("toy");
    const closed = vi.spyOn(first.engine, "close");
    const a = registry.hold("toy");
    const b = registry.hold("toy");
    a();
    a();
    await new Promise((r) => setTimeout(r, 40));
    expect(closed).not.toHaveBeenCalled();
    // Let go, and held again within the grace period: kept.
    b();
    const again = registry.hold("toy");
    await new Promise((r) => setTimeout(r, 40));
    expect(closed).not.toHaveBeenCalled();
    expect(await registry.language("toy")).toBe(first);
    // Let go for good: stopped, and the next use makes a new engine.
    again();
    await new Promise((r) => setTimeout(r, 40));
    expect(closed).toHaveBeenCalledOnce();
    expect(await registry.language("toy")).not.toBe(first);
  });
});

const grammar = JSON.stringify({ name: "toy", scopeName: "source.toy", patterns: [] });
const hash = createHash("sha256").update(grammar).digest("hex");

/** Serves a package `toy` whose grammar file holds `served`. */
const serve = (served: string) =>
  vi.stubGlobal("fetch", async (url: URL) => {
    if (url.pathname.endsWith("index.json"))
      return Response.json({
        playgrounds: 2,
        packages: [{ id: "toy", aliases: [], path: "toy" }],
        frames: { wasm: "w.html", eval: "e.html", plain: "p.html", render: "r.html" },
        blobs: "blobs/",
      });
    if (url.pathname.endsWith("g.json")) return new Response(served);
    return Response.json({
      manifest: 1,
      id: "toy",
      name: "Toy",
      version: "1",
      aliases: [],
      extensions: [".toy"],
      grammar: { scopeName: "source.toy", path: "g.json", hash },
      workers: [
        {
          id: "server",
          serves: ["lsp"],
          variants: [
            {
              runtime: "js",
              entry: "s.js",
              files: [{ path: "s.js", hash: "0".repeat(64), bytes: 1, compressed: 1 }],
              policy: "wasm",
            },
          ],
        },
      ],
      outputs: [],
      examples: [],
      license: "MIT",
    });
  });
