import { describe, expect, it } from "vitest";
import { Conflict, decodeProgram, encodeProgram, httpStorage, type Program } from "./storage.ts";

const program: Program = {
  language: "ocaml",
  files: [{ name: "main.ml", text: 'let () = print_endline "é ✓"' }],
};

describe("share links", () => {
  it("round-trip a program through the fragment", async () => {
    const value = await encodeProgram(program);
    expect(value).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await decodeProgram(value)).toEqual(program);
  });

  it("refuse what is not a program, and keep nothing else", async () => {
    expect(await decodeProgram("not base64 at all!")).toBeUndefined();
    const extra = await encodeProgram({ ...program, meta: { run: true } } as Program);
    expect(await decodeProgram(extra)).toEqual(program);
    const bad = await encodeProgram({ language: 3, files: [] } as unknown as Program);
    expect(await decodeProgram(bad)).toBeUndefined();
  });
});

describe("the HTTP adapter", () => {
  /** A fake backend that records requests. */
  function backend() {
    const seen: string[] = [];
    const store = new Map<string, { program: Program; version: number }>();
    const fake = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      const headers = new Headers(init?.headers);
      seen.push(
        `${method} ${url.pathname}${url.search} ${headers.get("Authorization") ?? ""} ${headers.get("If-Match") ?? ""}`.trim(),
      );
      const key = decodeURIComponent(url.pathname.split("/programs/")[1] ?? "");
      if (method === "GET" && !key)
        return Response.json({ entries: [...store.keys()].map((k) => ({ key: k, updated: "t" })) });
      if (method === "GET") {
        const e = store.get(key);
        return e
          ? Response.json(e.program, { headers: { ETag: `"${e.version}"` } })
          : new Response("", { status: 404 });
      }
      if (method === "PUT") {
        const e = store.get(key);
        if (e && headers.get("If-Match") !== `"${e.version}"`)
          return new Response("", { status: 412 });
        const version = (e?.version ?? 0) + 1;
        store.set(key, { program: JSON.parse(String(init?.body)) as Program, version });
        return Response.json({ key, updated: "t", version: `"${version}"` });
      }
      return new Response("", { status: 405 });
    };
    return { seen, fetch: fake as typeof fetch };
  }

  it("saves, loads with its version, refuses a stale save, and sends the site's headers", async () => {
    const b = backend();
    const s = httpStorage("https://example.test/api/", {
      fetch: b.fetch,
      headers: () => ({ Authorization: "Bearer t" }),
    });
    await s.save("a/b", program);
    const loaded = await s.load("a/b");
    expect(loaded).toEqual({ ...program, version: '"1"' });
    await s.save("a/b", program, loaded?.version);
    await expect(s.save("a/b", program, '"1"')).rejects.toBeInstanceOf(Conflict);
    expect(await s.load("missing")).toBeUndefined();
    expect((await s.list({ prefix: "a/" })).entries.map((e) => e.key)).toEqual(["a/b"]);
    expect(b.seen[0]).toBe("PUT /api/programs/a%2Fb Bearer t");
    expect(b.seen).toContain('PUT /api/programs/a%2Fb Bearer t "1"');
    expect(b.seen.at(-1)).toBe("GET /api/programs?prefix=a%2F Bearer t");
  });
});

describe("share links of any size", () => {
  it("carry a program far larger than one call can spread", async () => {
    // Incompressible text, so that the link itself is long.
    let seed = 1;
    const text = Array.from({ length: 400_000 }, () => {
      seed = (seed * 48271) % 2147483647;
      return String.fromCharCode(33 + (seed % 90));
    }).join("");
    const big: Program = { language: "ocaml", files: [{ name: "main.ml", text }] };
    expect(await decodeProgram(await encodeProgram(big))).toEqual(big);
  });

  it("are refused when they unpack past a megabyte, however small the link", async () => {
    const bomb = await encodeProgram({
      language: "ocaml",
      files: [{ name: "main.ml", text: " ".repeat(5_000_000) }],
    });
    expect(bomb.length).toBeLessThan(10_000);
    expect(await decodeProgram(bomb)).toBeUndefined();
  });
});
