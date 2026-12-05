import { chmod, mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { echoDirectory } from "../build/fixtures.ts";
import { verifySite } from "../build/verify.ts";
import { copyInto, joinBase } from "../build/copy-site.ts";
import { remarkPlaygrounds } from "../markdown/remark.ts";
import playgrounds, { solidHydrationHash } from "./index.ts";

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

/** The module `<Playground>` reads is registered at every setup; the tests count the rest. */
const isVite = (update: unknown) =>
  typeof update === "object" && update !== null && "vite" in update;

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
      '<script type="module" src="/playgrounds/element/define.js"></script>',
    );
    expect(first?.value).toContain('<paidia-playground language="echo" base="/playgrounds/">');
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
    expect(first?.value).toContain('label="a &lt;b&gt;"');
    expect(first?.value).not.toContain(" readonly>");
    expect(second?.type).toBe("code");
  });
});

describe("the build hook", () => {
  it("copies the playgrounds under base and appends their headers, rendered for the URL base", async () => {
    const from = await echoDirectory();
    const site = await mkdtemp(join(tmpdir(), "pg-site-"));
    await writeFile(join(site, "_headers"), "/*\n  X-Frame-Options: DENY\n");
    await copyInto(from, site, "/playgrounds/", true, { base: "/sub/playgrounds/" });
    expect(await readFile(join(site, "playgrounds", "index.json"), "utf8")).toContain('"echo"');
    const headers = await readFile(join(site, "_headers"), "utf8");
    expect(headers.startsWith("/*\n  X-Frame-Options: DENY\n")).toBe(true);
    expect(headers).toContain("# Playgrounds (packages/headers)\n/sub/playgrounds/frame/wasm/*");
    expect(headers).not.toContain("X-Frame-Options: DENY\n  X-Frame");
  });

  it("writes no header file for a host that sends none", async () => {
    const from = await echoDirectory();
    const site = await mkdtemp(join(tmpdir(), "pg-site-"));
    await copyInto(from, site, "/playgrounds/", true, { host: "none" });
    expect(await readFile(join(site, "playgrounds", "index.json"), "utf8")).toContain('"echo"');
    await expect(stat(join(site, "_headers"))).rejects.toThrow();
    await expect(stat(join(site, "playgrounds", "headers", "nginx.conf"))).rejects.toThrow();
  });

  it("renders nginx's file into the copy instead, and with the options", async () => {
    const from = await echoDirectory();
    const site = await mkdtemp(join(tmpdir(), "pg-site-"));
    await copyInto(from, site, "/playgrounds/", true, {
      host: "nginx",
      frameAncestors: "'self' https://example.org",
    });
    const conf = await readFile(join(site, "playgrounds", "headers", "nginx.conf"), "utf8");
    expect(conf).toContain("location ^~ /playgrounds/frame/wasm/");
    expect(conf).toContain("frame-ancestors 'self' https://example.org");
    await expect(stat(join(site, "_headers"))).rejects.toThrow();
  });

  it("builds a site that verifies, and fails the build when it does not", async () => {
    const from = await echoDirectory();
    const site = await mkdtemp(join(tmpdir(), "pg-site-"));
    const hooks = playgrounds({ dir: from, precompute: false }).hooks;
    const context = { dir: pathToFileURL(`${site}/`) };
    await writeFile(join(site, "index.html"), "<p>no playground</p>");
    await hooks["astro:build:done"](context);
    expect((await verifySite(site, { base: "/playgrounds/" })).filter((f) => !f.ok)).toEqual([]);
    // A site that turns the rules off has frames with the site's own policy.
    const other = await mkdtemp(join(tmpdir(), "pg-site-"));
    await writeFile(join(other, "_headers"), "/*\n  Content-Security-Policy: default-src 'none'\n");
    await expect(
      playgrounds({ dir: from, precompute: false, headers: false }).hooks["astro:build:done"]({
        dir: pathToFileURL(`${other}/`),
      }),
    ).rejects.toThrow(/does not serve the playgrounds as cloudflare would/);
    await expect(
      playgrounds({ dir: from, precompute: false, headers: false, verify: "warn" }).hooks[
        "astro:build:done"
      ]({ dir: pathToFileURL(`${other}/`) }),
    ).resolves.toBeUndefined();
  });

  it("adds the hash of Solid's hydration script to a site with a CSP", async () => {
    const hash = await solidHydrationHash();
    expect(hash).toMatch(/^sha256-[A-Za-z0-9+/]{43}=$/);
    const updates: unknown[] = [];
    const hooks = playgrounds({ dir: await echoDirectory() }).hooks;
    const setup = (config: object) =>
      hooks["astro:config:setup"]({
        config: {
          markdown: { processor: { name: "unified", options: { remarkPlugins: [] } } },
          ...config,
        },
        updateConfig: (c: unknown) => updates.push(c),
      } as never);
    await setup({});
    expect(updates.filter((u) => !isVite(u))).toEqual([]);
    await setup({ security: { csp: true } });
    expect(updates.filter((u) => !isVite(u))).toEqual([
      { security: { csp: { scriptDirective: { hashes: [hash] } } } },
    ]);
  });

  it("joins the Markdown processor's own plugin list, and falls back to markdown.remarkPlugins", async () => {
    const hooks = playgrounds({ dir: await echoDirectory() }).hooks;
    const lists = { remarkPlugins: [] as unknown[], mdastPlugins: [] as unknown[] };
    const updates: unknown[] = [];
    for (const name of ["unified", "satteri"])
      await hooks["astro:config:setup"]({
        config: { markdown: { processor: { name, options: lists } } },
        updateConfig: (c: unknown) => updates.push(c),
      } as never);
    expect(lists.remarkPlugins).toHaveLength(1);
    expect(lists.mdastPlugins).toHaveLength(1);
    expect(updates.filter((u) => !isVite(u))).toEqual([]);
    await hooks["astro:config:setup"]({
      config: {},
      updateConfig: (c: unknown) => updates.push(c),
    } as never);
    expect(updates.filter((u) => !isVite(u))).toHaveLength(1);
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
});
