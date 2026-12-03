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

  it("asks again for the frame documents after a failed fetch", async () => {
    let failing = true;
    vi.stubGlobal("fetch", async () =>
      failing
        ? new Response("", { status: 500 })
        : Response.json({ render: { path: "frame/render.html" } }),
    );
    const registry = new Registry("https://example.test/pg/");
    await expect(registry.rendererFrame()).rejects.toThrow(/HTTP 500/);
    failing = false;
    expect(await registry.rendererFrame()).toBe("https://example.test/pg/frame/render.html");
  });

  it("loads a grammar whose sha256 the manifest gives, and refuses one that differs (D51)", async () => {
    const grammar = JSON.stringify({ name: "toy", scopeName: "source.toy", patterns: [] });
    const hash = createHash("sha256").update(grammar).digest("hex");
    const serve = (served: string) =>
      vi.stubGlobal("fetch", async (url: URL) => {
        if (url.pathname.endsWith("index.json"))
          return Response.json({ packages: [{ id: "toy", aliases: [], path: "toy" }] });
        if (url.pathname.endsWith("frames.json"))
          return Response.json({
            wasm: { path: "w.html" },
            eval: { path: "e.html" },
            render: { path: "r.html" },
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
    serve(grammar);
    expect((await new Registry("https://example.test/pg/").language("toy")).grammar).toBe("toy");
    serve(grammar.replace("toy", "evil"));
    await expect(new Registry("https://example.test/pg/").language("toy")).rejects.toThrow(
      /g\.json: its sha256 differs/,
    );
  });
});
