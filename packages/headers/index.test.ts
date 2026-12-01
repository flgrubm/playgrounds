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
    expect(frame?.detach).toEqual([
      "Content-Security-Policy",
      "X-Content-Type-Options",
      "Cross-Origin-Resource-Policy",
    ]);
    expect(frame?.set["Content-Security-Policy"]).toMatch(/; frame-ancestors 'self'$/);
    expect(frame?.set["Content-Security-Policy"]).toContain("sandbox allow-scripts");
    expect(
      fixture.some((r) => "X-Frame-Options" in r.set || r.detach.includes("X-Frame-Options")),
    ).toBe(false);
  });

  it("detach what they set, so that a host joining rules sends each header once", () => {
    for (const rule of fixture)
      for (const name of Object.keys(rule.set))
        if (name !== "Cache-Control")
          expect(rule.detach, `${rule.pattern} ${name}`).toContain(name);
  });

  it("render the same rules for Cloudflare and Netlify, nginx and Caddy", () => {
    golden("_headers", toHeadersFile(fixture));
    golden("nginx.conf", toNginx(fixture));
    golden("Caddyfile", toCaddy(fixture));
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
