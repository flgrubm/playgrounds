import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { echoDirectory } from "../build/fixtures.ts";
import { headersAt, serveDirectory, toNodeHandler } from "./index.ts";

const get = (path: string, headers: Record<string, string> = {}, method = "GET") =>
  new Request(`http://localhost${path}`, { headers, method });

describe("serveDirectory", () => {
  it("serves a frame document with its own policy, framed by its site, whatever the site sends", async () => {
    const dir = await echoDirectory({ precompress: true });
    const handle = serveDirectory(dir, {
      base: "/playgrounds/",
      siteHeaders: () => ({
        "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
        "X-Frame-Options": "DENY",
      }),
    });
    const index = (await (await handle(get("/playgrounds/index.json")))?.json()) as {
      frames: { eval: string };
    };
    const frame = await handle(get(`/playgrounds/${index.frames.eval}`));
    expect(frame?.status).toBe(200);
    const csp = frame?.headers.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toMatch(/sandbox allow-scripts; frame-ancestors 'self'$/);
    expect(csp).not.toContain("'none'; frame-ancestors 'none'");
    expect(frame?.headers.get("Content-Type")).toContain("text/html");
    // Kept by default (D18); the site's own value stays.
    expect(frame?.headers.get("X-Frame-Options")).toBe("DENY");
  });

  it("detaches X-Frame-Options from the frames when asked", async () => {
    const dir = await echoDirectory();
    const handle = serveDirectory(dir, {
      xFrameOptions: "detach",
      siteHeaders: () => ({ "X-Frame-Options": "DENY" }),
    });
    const index = (await (await handle(get("/index.json")))?.json()) as {
      frames: { wasm: string };
    };
    expect((await handle(get(`/${index.frames.wasm}`)))?.headers.has("X-Frame-Options")).toBe(
      false,
    );
    expect((await handle(get("/index.json")))?.headers.get("X-Frame-Options")).toBe("DENY");
  });

  it("answers nothing outside its base, outside the directory or for a missing file", async () => {
    const dir = await echoDirectory();
    const handle = serveDirectory(dir, { base: "/p/" });
    expect(await handle(get("/index.json"))).toBeUndefined();
    expect(await handle(get("/p/nope.json"))).toBeUndefined();
    expect(await handle(get("/p/../index.json"))).toBeUndefined();
    expect(await handle(get("/p/%2e%2e/%2e%2e/etc/passwd"))).toBeUndefined();
    expect(await handle(get("/p/index.json", {}, "POST"))).toBeUndefined();
    expect((await handle(get("/p/index.json", {}, "HEAD")))?.status).toBe(200);
  });

  it("serves a path without .html and redirects the .html request, as Cloudflare does", async () => {
    const dir = await echoDirectory();
    await writeFile(join(dir, "page.html"), "<p>x</p>");
    const none = serveDirectory(dir);
    expect(await none(get("/page"))).toBeUndefined();
    expect((await none(get("/page.html")))?.status).toBe(200);
    const cloudflare = serveDirectory(dir, { htmlHandling: "cloudflare" });
    expect(await (await cloudflare(get("/page")))?.text()).toBe("<p>x</p>");
    const redirect = await cloudflare(get("/page.html?q=1"));
    expect([redirect?.status, redirect?.headers.get("Location")]).toEqual([308, "/page?q=1"]);
    // A frame is matched by its rule at the path served, without .html.
    const index = (await (await cloudflare(get("/index.json")))?.json()) as {
      frames: { plain: string };
    };
    const bare = await cloudflare(get(`/${index.frames.plain.replace(/\.html$/, "")}`));
    expect(bare?.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'self'");
  });

  it("serves a brotli sibling to a browser that accepts it", async () => {
    const dir = await echoDirectory({ precompress: true });
    const handle = serveDirectory(dir, { precompressed: true });
    const plain = await handle(get("/index.json"));
    expect(plain?.headers.get("Content-Encoding")).toBeNull();
    const br = await handle(get("/index.json", { "Accept-Encoding": "gzip, br" }));
    expect(br?.headers.get("Content-Encoding")).toBe("br");
    expect(br?.headers.get("Vary")).toBe("Accept-Encoding");
    expect(br?.headers.get("Content-Type")).toBe("application/json");
  });

  it("works as a Node handler, and passes on what it does not answer", async () => {
    const dir = await echoDirectory();
    const server = createServer((request, response) =>
      toNodeHandler(serveDirectory(dir))(request, response, () => {
        response.writeHead(418);
        response.end("next");
      }),
    );
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const ok = await fetch(`${origin}/index.json`);
      expect(ok.status).toBe(200);
      expect(ok.headers.get("Cache-Control")).toContain("must-revalidate");
      expect(((await ok.json()) as { playgrounds: number }).playgrounds).toBe(2);
      expect((await fetch(`${origin}/missing`)).status).toBe(418);
    } finally {
      server.close();
    }
  });
});

describe("headersAt", () => {
  it("applies rules in order, detaching before setting, and joins repeated values", () => {
    const rules = [
      { pattern: "/a/*", detach: ["X"], set: { Y: "1", Z: "a" } },
      { pattern: "/a/b", detach: [], set: { z: "b" } },
      { pattern: "/c", detach: [], set: { Y: "no" } },
    ];
    expect(headersAt("/a/b", rules, { x: "site", Z: "site" })).toEqual({
      Y: "1",
      z: "site, a, b",
    });
    expect(headersAt("/a/b", rules, { x: "site" })).not.toHaveProperty("x");
    expect(headersAt("/a/b", rules, {})["Y"]).toBe("1");
    expect(headersAt("/d", rules, { k: "v" })).toEqual({ k: "v" });
  });

  it("sends only the file's type from a directory without headers.json", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bare-"));
    await writeFile(join(dir, "a.txt"), "a");
    const answer = await serveDirectory(dir)(get("/a.txt"));
    expect(answer?.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    expect(answer?.headers.has("Cache-Control")).toBe(false);
  });
});
