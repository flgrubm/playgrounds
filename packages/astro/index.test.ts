import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyInto, remarkPlaygrounds } from "./index.ts";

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
