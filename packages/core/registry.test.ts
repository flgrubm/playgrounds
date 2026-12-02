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
});
