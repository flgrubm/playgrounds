import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { mergeCsp, pageAdditions, rules, toCaddy, toHeadersFile, toNginx } from "./index.ts";

const fixture = rules({
  base: "/playgrounds",
  frames: [
    {
      path: "frame/wasm.0123456789ab.html",
      header:
        "default-src 'none'; script-src 'sha256-AAAA' blob: 'wasm-unsafe-eval'; worker-src blob:; base-uri 'none'; form-action 'none'; sandbox allow-scripts",
    },
    {
      path: "frame/eval.ba9876543210.html",
      header:
        "default-src 'none'; script-src 'sha256-AAAA' blob: 'wasm-unsafe-eval' 'unsafe-eval'; worker-src blob:; base-uri 'none'; form-action 'none'; sandbox allow-scripts",
    },
  ],
});

/** The renderers' output against golden files; UPDATE_GOLDEN=1 rewrites them. */
const golden = (name: string, text: string) => {
  const path = join(import.meta.dirname, "golden", name);
  if (process.env["UPDATE_GOLDEN"]) writeFileSync(path, text);
  expect(text).toBe(readFileSync(path, "utf8"));
};

describe("headers", () => {
  it("give each frame its own policy, framed only by its site", () => {
    const frame = fixture[0];
    expect(frame?.detach).toEqual(["Content-Security-Policy", "Cross-Origin-Resource-Policy"]);
    expect(frame?.set["Content-Security-Policy"]).toMatch(/; frame-ancestors 'self'$/);
    expect(frame?.set["Content-Security-Policy"]).toContain("sandbox allow-scripts");
    expect(
      fixture.some((r) => "X-Frame-Options" in r.set || r.detach.includes("X-Frame-Options")),
    ).toBe(false);
  });

  it("detach CORP before setting it, and never X-Content-Type-Options", () => {
    for (const rule of fixture) {
      // A joined `same-origin, same-origin` is no valid policy: it would switch CORP off.
      expect(rule.detach, rule.pattern).toContain("Cross-Origin-Resource-Policy");
      // Fetch reads only the first value; a host may reserve the header and refuse a detach.
      expect(rule.detach, rule.pattern).not.toContain("X-Content-Type-Options");
      expect(rule.set["X-Content-Type-Options"]).toBe("nosniff");
    }
  });

  it("give a frame its policy at its path without .html too, where hosts serve it", () => {
    const file = toHeadersFile(fixture);
    for (const frame of fixture.filter((r) => r.pattern.endsWith(".html"))) {
      const bare = frame.pattern.slice(0, -".html".length);
      const block = file.split(`${bare}\n`)[1]?.split(/\n(?=\/)/)[0] ?? "";
      expect(block).toContain("! Content-Security-Policy");
      expect(block).toContain("frame-ancestors 'self'");
    }
  });

  it("render the same rules for Cloudflare and Netlify, nginx and Caddy", () => {
    golden("_headers", toHeadersFile(fixture));
    golden("nginx.conf", toNginx(fixture));
    golden("Caddyfile", toCaddy(fixture));
  });

  it("serve brotli siblings from nginx and Caddy when precompressed, under a nested base", () => {
    const options = {
      base: "/chat/playgrounds/",
      frames: [{ path: "frame/wasm.0123456789ab.html", header: "default-src 'none'" }],
    };
    const nested = rules({ ...options, precompressed: true });
    expect(nested.map((r) => r.pattern)).toEqual([
      "/chat/playgrounds/frame/wasm.0123456789ab.html",
      "/chat/playgrounds/packages/*",
      "/chat/playgrounds/index.json",
      "/chat/playgrounds/frames.json",
      "/chat/playgrounds/element/*",
    ]);
    // `_headers` hosts compress by themselves: the same file as without.
    expect(toHeadersFile(nested)).toBe(toHeadersFile(rules(options)));
    golden("nginx-precompressed.conf", toNginx(nested));
    golden("Caddyfile-precompressed", toCaddy(nested));
  });

  it("merge a page's additions into its own policy", () => {
    expect(
      mergeCsp("default-src 'none'; script-src 'self' 'sha256-x'; img-src 'self'", pageAdditions()),
    ).toBe(
      "default-src 'none'; script-src 'self' 'sha256-x'; img-src 'self' blob:; frame-src 'self'; connect-src 'self'",
    );
  });

  it("refuse a _headers line over the hosts' limit", () => {
    expect(() =>
      toHeadersFile([{ pattern: "/x", detach: [], set: { "X-Long": "a".repeat(2000) } }]),
    ).toThrow(/2,000/);
  });
});
