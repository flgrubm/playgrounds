import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type HeadersData, rulesFor, toCaddy, toHeadersFile, toNginx } from "../headers/index.ts";
import { echoPackage, fakeFrames } from "./fixtures.ts";
import { assembleSite } from "./site.ts";
import {
  allows,
  effectiveHeaders,
  parseHeadersFile,
  patternMatches,
  verifySite,
} from "./verify.ts";

const PAGE_POLICY =
  "default-src 'none'; script-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:";

/** A site as the Astro integration leaves it: pages, the directory at /playgrounds/, `_headers`. */
async function site(
  change: (parts: {
    headers: string;
    page: string;
    dir: string;
    root: string;
  }) => Promise<void> | void = () => {},
): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "site-"));
  const dir = join(root, "playgrounds");
  await assembleSite({ out: dir, frames: await fakeFrames(), packages: [await echoPackage()] });
  const data = JSON.parse(await readFile(join(dir, "headers.json"), "utf8")) as HeadersData;
  const parts = {
    headers: `/*\n  Content-Security-Policy: ${PAGE_POLICY}\n  X-Frame-Options: DENY\n${toHeadersFile(rulesFor(data, { base: "/playgrounds/" }))}`,
    page: `<!doctype html><meta http-equiv="content-security-policy" content="${PAGE_POLICY.replaceAll("'", "&#39;")}"><paidia-playground language="echo">x</paidia-playground>`,
    dir,
    root,
  };
  await change(parts);
  await writeFile(join(root, "_headers"), parts.headers);
  await mkdir(join(root, "page"), { recursive: true });
  await writeFile(join(root, "page", "index.html"), parts.page);
  return root;
}

const failures = async (
  root: string,
  options: Parameters<typeof verifySite>[1] = { base: "/playgrounds/" },
) => (await verifySite(root, options)).filter((f) => !f.ok);

describe("verifySite", () => {
  it("passes a site whose _headers is the integration's output", async () => {
    const root = await site();
    const findings = await verifySite(root, { base: "/playgrounds/" });
    expect(findings.filter((f) => !f.ok)).toEqual([]);
    expect(findings.map((f) => f.check)).toContain("pages");
  });

  it("notes X-Frame-Options a frame still carries, and passes once detached", async () => {
    const root = await site();
    const note = (await verifySite(root, { base: "/playgrounds/" })).find((f) =>
      f.message?.includes("X-Frame-Options: DENY"),
    );
    expect(note?.ok).toBe(true);
    const detached = await site(async (parts) => {
      parts.headers = parts.headers.replaceAll(
        "  ! Cross-Origin-Resource-Policy\n",
        "  ! Cross-Origin-Resource-Policy\n  ! X-Frame-Options\n",
      );
    });
    const findings = await verifySite(detached, { base: "/playgrounds/", xFrameOptions: "detach" });
    expect(findings.some((f) => f.message?.includes("X-Frame-Options: DENY"))).toBe(false);
  });

  it("fails a frame the site's own policy reaches, and one with two policies", async () => {
    // Without the directory's rules, the site's `/*` policy is the frame's.
    const bare = await site((parts) => {
      parts.headers = `/*\n  Content-Security-Policy: ${PAGE_POLICY}\n`;
    });
    const missing = await failures(bare);
    expect(
      missing.some(
        (f) => f.check.startsWith("frame wasm") && /other than its own/.test(f.message ?? ""),
      ),
    ).toBe(true);
    // The directory's rules first, the site's after: both policies join.
    const joined = await site((parts) => {
      parts.headers = `${parts.headers.replace(/^\/\*[\s\S]*?\n\/playgrounds/, "/playgrounds")}\n/*\n  Content-Security-Policy: ${PAGE_POLICY}\n`;
    });
    expect((await failures(joined)).some((f) => /more than one policy/.test(f.message ?? ""))).toBe(
      true,
    );
  });

  it("fails a detach of a reserved header, and a file over the host's limits", async () => {
    const reserved = await site((parts) => {
      parts.headers += "\n/x\n  ! X-Content-Type-Options\n";
    });
    expect((await failures(reserved)).map((f) => f.check)).toContain("_headers detach");
    const many = await site((parts) => {
      parts.headers += Array.from({ length: 100 }, (_, i) => `\n/r${i}\n  A: b`).join("");
    });
    expect((await failures(many)).map((f) => f.check)).toContain("_headers rules");
    // Netlify has no such limit.
    expect(await failures(many, { base: "/playgrounds/", host: "netlify" })).toEqual([]);
  });

  it("fails a page whose policy lacks frame-src or connect-src, in its header or its meta element", async () => {
    const narrow = await site((parts) => {
      parts.page = parts.page.replaceAll(
        "frame-src &#39;self&#39;",
        "frame-src https://other.example",
      );
      parts.headers = parts.headers.replace("frame-src 'self'", "frame-src https://other.example");
    });
    const found = await failures(narrow);
    expect(found.filter((f) => f.check === "page /page/").map((f) => f.message)).toEqual([
      "its policy does not allow 'self' in frame-src",
      "its policy does not allow 'self' in frame-src",
    ]);
  });

  it("fails a missing blob, a changed blob and an index that is not valid", async () => {
    const missing = await site();
    const { readdir } = await import("node:fs/promises");
    const [blob] = await readdir(join(missing, "playgrounds", "blobs"));
    await rm(join(missing, "playgrounds", "blobs", blob ?? ""));
    expect((await failures(missing)).some((f) => f.check.startsWith("blob "))).toBe(true);
    const changed = await site();
    const [name] = await readdir(join(changed, "playgrounds", "blobs"));
    await writeFile(join(changed, "playgrounds", "blobs", name ?? ""), "changed");
    expect((await failures(changed)).some((f) => /sha256/.test(f.message ?? ""))).toBe(true);
    const broken = await site();
    await writeFile(join(broken, "playgrounds", "index.json"), '{"playgrounds":1}');
    expect((await failures(broken))[0]?.check).toBe("the directory at /playgrounds/");
  });

  it("holds nginx and Caddy to the file headers.json renders for the base", async () => {
    const root = await site();
    const dir = join(root, "playgrounds");
    const data = JSON.parse(await readFile(join(dir, "headers.json"), "utf8")) as Parameters<
      typeof rulesFor
    >[0];
    const list = rulesFor(data, { base: "/playgrounds/" });
    await mkdir(join(dir, "headers"), { recursive: true });
    expect(await failures(root, { base: "/playgrounds/", host: "nginx" })).toHaveLength(1);
    await writeFile(join(dir, "headers", "nginx.conf"), toNginx(list));
    await writeFile(join(dir, "headers", "Caddyfile"), `${toCaddy(list)}# edited\n`);
    expect(await failures(root, { base: "/playgrounds/", host: "nginx" })).toEqual([]);
    expect((await failures(root, { base: "/playgrounds/", host: "caddy" }))[0]?.check).toBe(
      "Caddyfile",
    );
  });
});

describe("a host that sends no headers", () => {
  /** A site as GitHub Pages would serve it: no `_headers`, the policy in a meta. */
  const bare = async (change: (parts: { page: string }) => void = () => {}) => {
    const root = await site((parts) => {
      parts.headers = "";
      change(parts);
    });
    await rm(join(root, "_headers"));
    return root;
  };
  const none = { base: "/playgrounds/", host: "none" } as const;

  it("passes with no _headers when the page's meta policy comes first", async () => {
    const root = await bare();
    const findings = await verifySite(root, none);
    expect(findings.filter((f) => !f.ok)).toEqual([]);
    expect(findings.map((f) => f.check)).toContain("page meta policies");
    // The same site fails for a host that reads _headers.
    expect((await failures(root)).map((f) => f.check)).toContain("_headers");
  });

  it("fails a page with no meta policy, or with one after another element", async () => {
    const without = await bare((parts) => {
      parts.page = '<!doctype html><paidia-playground language="echo">x</paidia-playground>';
    });
    expect((await failures(without, none)).map((f) => f.check)).toEqual(["page /page/"]);
    const late = await bare((parts) => {
      parts.page = `<!doctype html><head><script src="/a.js"></script>${parts.page}</head>`;
    });
    expect((await failures(late, none)).map((f) => f.check)).toEqual(["page /page/"]);
    const charset = await bare((parts) => {
      parts.page = `<!doctype html><head><meta charset="utf-8">${parts.page}</head>`;
    });
    expect(await failures(charset, none)).toEqual([]);
  });

  it("fails a meta policy with a directive that a meta policy ignores", async () => {
    const root = await bare((parts) => {
      parts.page = parts.page.replace('content="', 'content="frame-ancestors &#39;none&#39;; ');
    });
    const [found] = await failures(root, none);
    expect(found?.message).toContain("frame-ancestors");
  });

  it("holds a frame document to its own first meta policy", async () => {
    const root = await bare();
    const dir = join(root, "playgrounds");
    const index = JSON.parse(await readFile(join(dir, "index.json"), "utf8")) as {
      frames: Record<string, string>;
    };
    const path = join(dir, index.frames["plain"] ?? "");
    const html = await readFile(path, "utf8");
    await writeFile(path, html.replace("default-src 'none'", "default-src 'none'; connect-src *"));
    expect((await failures(root, none)).map((f) => f.check)).toEqual(["frame plain meta policy"]);
    await writeFile(path, html.replace(/<meta http-equiv[^>]*>/, ""));
    expect((await failures(root, none)).map((f) => f.check)).toEqual(["frame plain meta policy"]);
  });
});

describe("a host's reading of _headers", () => {
  it("matches splats and placeholders, and applies blocks in file order", () => {
    expect(patternMatches("/a/*", "/a/b/c")).toBe(true);
    expect(patternMatches("/a/:x/c", "/a/b/c")).toBe(true);
    expect(patternMatches("/a/:x/c", "/a/b/d/c")).toBe(false);
    expect(patternMatches("/a.b", "/axb")).toBe(false);
    const { blocks } = parseHeadersFile(
      "# a comment\n/*\n  A: 1\n  ! B\n/a/*\n  ! A\n  A: 2\nhttps://x.example/*\n  C: 3\n",
    );
    expect(blocks).toHaveLength(2);
    expect(effectiveHeaders("/a/b", blocks)).toEqual({ A: "2" });
    expect(effectiveHeaders("/z", blocks)).toEqual({ A: "1" });
  });
});

describe("a page's policy", () => {
  it("allows a source by the directive, its fallbacks, or none at all", () => {
    expect(allows("default-src 'none'", "frame-src", "'self'")).toBe(false);
    expect(allows("default-src 'none'; child-src 'self'", "frame-src", "'self'")).toBe(true);
    expect(allows("script-src 'self'", "connect-src", "'self'")).toBe(true);
    expect(allows("connect-src *", "connect-src", "https://run.example.org")).toBe(true);
    expect(allows("img-src *", "img-src", "blob:")).toBe(false);
    expect(allows("connect-src 'self'", "connect-src", "https://run.example.org")).toBe(false);
  });
});
