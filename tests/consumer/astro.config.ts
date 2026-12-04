import solid from "@astrojs/solid-js";
import { defineConfig } from "astro/config";
import playgrounds from "code-playgrounds/astro";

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
      // Solid's hydration bootstrap (`window._$HY`), which @astrojs/solid-js injects
      // and Astro's CSP does not hash, is added by the playgrounds integration.
      scriptDirective: { resources: ["'self'"] },
      styleDirective: { resources: ["'self'"] },
    },
  },
});
