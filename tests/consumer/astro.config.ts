import solid from "@astrojs/solid-js";
import { defineConfig } from "astro/config";
import playgrounds from "playgrounds/astro";

const dir = process.env["PLAYGROUNDS_DIR"];
if (!dir) throw new Error("PLAYGROUNDS_DIR: the built playgrounds directory");

export default defineConfig({
  integrations: [solid(), playgrounds({ dir, base: "/playgrounds/" })],
  // A strict policy, as a meta element with hashes for Astro's own inline
  // scripts, plus what a page with playgrounds needs (packages/headers'
  // pageAdditions): the frames, the packages' files, and blob: images.
  security: {
    csp: {
      directives: [
        "default-src 'none'",
        "connect-src 'self'",
        "frame-src 'self'",
        "img-src 'self' blob:",
        "base-uri 'none'",
        "form-action 'none'",
      ],
      scriptDirective: {
        resources: ["'self'"],
        // Solid's hydration bootstrap (`window._$HY`), which @astrojs/solid-js
        // 8.0.0 injects and Astro 7.4's CSP does not hash. It changes with
        // @solidjs/web: the island then stays unhydrated and the e2e test says so.
        hashes: ["sha256-7Q4kBYfKmy9czl9wLmwebZQyetds8mTm3jrOuCYWmfg="],
      },
      styleDirective: { resources: ["'self'"] },
    },
  },
});
