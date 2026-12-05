import { afterEach, describe, expect, it, vi } from "vitest";
import { configure } from "./config.ts";
import { frameSource } from "./frames.ts";

const root = new URL("https://cdn.example/npm/lang@1/cdn/index.json");
const path = "frame/wasm/0123456789ab.html";

afterEach(() => {
  vi.unstubAllGlobals();
  configure({ frames: "auto" });
});

describe("which way a frame document is opened (D88)", () => {
  const page = (origin: string) =>
    vi.stubGlobal("location", { origin, href: `${origin}/page.html` });

  it("serves by URL, whatever the origin, while nothing can make an inline document", async () => {
    page("https://site.example");
    expect(await frameSource("wasm", path, root)).toEqual({
      url: `https://cdn.example/npm/lang@1/cdn/${path}`,
    });
  });

  it("serves a document from the page's own origin by URL", async () => {
    page("https://site.example");
    configure({ frameDocument: async () => "<html>" });
    expect(await frameSource("wasm", path, new URL("https://site.example/pg/index.json"))).toEqual({
      url: `https://site.example/pg/${path}`,
    });
  });

  it("makes the frame inline when `auto` finds the document on another origin", async () => {
    page("https://site.example");
    configure({ frameDocument: async (kind) => `<html data-kind="${kind}">` });
    expect(await frameSource("wasm", path, root)).toEqual({ srcdoc: '<html data-kind="wasm">' });
  });

  it("`inline` is always inline, and a URL names the directory of copied documents", async () => {
    page("https://site.example");
    configure({ frames: "inline", frameDocument: async () => "<doc>" });
    expect(await frameSource("wasm", path, new URL("https://site.example/pg/index.json"))).toEqual({
      srcdoc: "<doc>",
    });
    configure({ frames: "/frames/" });
    expect(await frameSource("wasm", path, root)).toEqual({
      url: "https://site.example/frames/wasm/0123456789ab.html",
    });
  });
});
