import { chmod, mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyInto, joinBase, remarkPlaygrounds, serve } from "./index.ts";

/** A playgrounds directory with the echo language. */
async function playgroundsDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pg-astro-"));
  await mkdir(join(dir, "packages", "echo.abc"), { recursive: true });
  await mkdir(join(dir, "headers"));
  await writeFile(
    join(dir, "index.json"),
    JSON.stringify({ packages: [{ id: "echo", aliases: ["ech"], path: "packages/echo.abc/" }] }),
  );
  await writeFile(
    join(dir, "packages", "echo.abc", "manifest.json"),
    JSON.stringify({ grammar: { path: "g.json" } }),
  );
  await writeFile(
    join(dir, "packages", "echo.abc", "g.json"),
    JSON.stringify({
      name: "echo",
      scopeName: "source.echo",
      patterns: [{ match: "\\becho\\b", name: "keyword.control.echo" }],
    }),
  );
  await writeFile(
    join(dir, "headers", "_headers"),
    "/playgrounds/frame/x.html\n  ! Content-Security-Policy\n",
  );
  return dir;
}

describe("the remark plugin", () => {
  it("gives a prelude or setup fence to the next playground of its language, as templates", async () => {
    const plugin = remarkPlaygrounds({ dir: await playgroundsDir(), base: "/playgrounds" });
    const tree = {
      type: "root",
      children: [
        { type: "code", lang: "echo", meta: "setup", value: "echo <s>" },
        { type: "code", lang: "ech", meta: "prelude", value: "echo p" },
        { type: "code", lang: "echo", meta: "playground", value: "echo code" },
        { type: "code", lang: "echo", meta: "playground", value: "echo second" },
      ],
    };
    plugin(tree);
    const [setup, prelude, first, second] = tree.children as { type: string; value: string }[];
    // The part fences leave nothing on the page.
    expect(setup).toEqual({ type: "html", value: "" });
    expect(prelude).toEqual({ type: "html", value: "" });
    expect(first?.value).toContain("<template data-prelude>echo p</template>");
    expect(first?.value).toContain("<template data-setup>echo &lt;s&gt;</template>");
    // Taken once: the next playground has none.
    expect(second?.value).not.toContain("<template");
  });

  it("turns playground fences into elements, highlighted, with one script per page", async () => {
    const plugin = remarkPlaygrounds({ dir: await playgroundsDir(), base: "/playgrounds" });
    const tree = {
      type: "root",
      children: [
        { type: "code", lang: "ech", meta: "playground", value: 'echo "<b>"' },
        { type: "code", lang: "echo", meta: 'playground readonly label="Second"', value: "echo 2" },
        { type: "code", lang: "echo", meta: null, value: "not a playground" },
        { type: "code", lang: "cobol", meta: "playground", value: "unknown language" },
      ],
    };
    plugin(tree);
    const [first, second, plain, unknown] = tree.children as { type: string; value: string }[];
    expect(first?.type).toBe("html");
    expect(first?.value).toContain(
      '<script type="module" src="/playgrounds/element/code-playground.js"></script>',
    );
    expect(first?.value).toContain('<code-playground language="echo" base="/playgrounds/">');
    expect(first?.value).toContain('<span class="pg-t-keyword">echo</span>');
    expect(first?.value).toContain("&lt;b&gt;");
    expect(first?.value).not.toMatch(/style=/);
    expect(second?.value).not.toContain("<script");
    expect(second?.value).toContain('label="Second" readonly>');
    expect(plain?.type).toBe("code");
    expect(unknown?.type).toBe("code");
  });

  it("reads a label with spaces, and escapes it into the attribute", async () => {
    const plugin = remarkPlaygrounds({ dir: await playgroundsDir(), base: "/playgrounds/" });
    const tree = {
      type: "root",
      children: [
        { type: "code", lang: "echo", meta: 'label="a <b> "x" readonly" playground', value: "x" },
        { type: "code", lang: "echo", meta: 'label="a playground"', value: "y" },
      ],
    };
    plugin(tree);
    const [first, second] = tree.children as { type: string; value: string }[];
    expect(first?.value).toContain('label="a &lt;b&gt; "');
    expect(first?.value).not.toContain(" readonly>");
    expect(second?.type).toBe("code");
  });
});

describe("the build hook", () => {
  it("copies the playgrounds under base and appends their headers", async () => {
    const from = await playgroundsDir();
    const site = await mkdtemp(join(tmpdir(), "pg-site-"));
    await writeFile(join(site, "_headers"), "/*\n  X-Frame-Options: DENY\n");
    await copyInto(from, site, "/playgrounds/", true);
    expect(await readFile(join(site, "playgrounds", "index.json"), "utf8")).toContain('"echo"');
    const headers = await readFile(join(site, "_headers"), "utf8");
    expect(headers.startsWith("/*\n  X-Frame-Options: DENY\n")).toBe(true);
    expect(headers).toContain("# Playgrounds (packages/headers)\n/playgrounds/frame/x.html");
  });
});

describe("the integration's helpers", () => {
  it("joins Astro's base and the playgrounds' into one URL path", () => {
    expect(joinBase("/", "/playgrounds/")).toBe("/playgrounds/");
    expect(joinBase("/sub", "playgrounds")).toBe("/sub/playgrounds/");
    expect(joinBase("/sub/", "/playgrounds/")).toBe("/sub/playgrounds/");
  });

  it("copies read-only files as writable ones", async () => {
    const from = await playgroundsDir();
    await chmod(join(from, "index.json"), 0o444);
    const site = await mkdtemp(join(tmpdir(), "pg-site-"));
    await copyInto(from, site, "/playgrounds/", false);
    expect((await stat(join(site, "playgrounds", "index.json"))).mode & 0o200).toBe(0o200);
  });

  it("serves the directory under its URL on the dev server, and nothing outside it", async () => {
    const handler = serve(await playgroundsDir(), "/sub/playgrounds/");
    const call = (url: string) =>
      new Promise<{ body?: string; type?: string; next?: boolean }>((resolve) => {
        const headers: Record<string, string> = {};
        handler(
          { url } as never,
          {
            setHeader: (name: string, value: string) => {
              headers[name] = value;
            },
            end: (body: Buffer) =>
              resolve({
                body: body.toString(),
                ...(headers["Content-Type"] ? { type: headers["Content-Type"] } : {}),
              }),
          } as never,
          () => resolve({ next: true }),
        );
      });
    const index = await call("/sub/playgrounds/index.json");
    expect(index.type).toBe("application/json");
    expect(index.body).toContain('"echo"');
    expect(await call("/other/index.json")).toEqual({ next: true });
    expect(await call("/sub/playgrounds/../../../etc/passwd")).toEqual({ next: true });
    expect(await call("/sub/playgrounds/%E0%A4%A")).toEqual({ next: true });
  });
});
