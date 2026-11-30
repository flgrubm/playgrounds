/**
 * Bundles the toplevel worker's glue (./toplevel.ts, with `serve` from
 * packages/worker) into one classic script, `<out>/toplevel.js`. OxCaml's
 * package bundles its own entry (../oxcaml/toplevel.ts) the same way.
 *
 *   node languages/ocaml/build.ts <out> [entry]
 */
import { join } from "node:path";
import { build } from "vite";

const [out, entry = join(import.meta.dirname, "toplevel.ts")] = process.argv.slice(2);
if (!out) {
  console.error("usage: build.ts <out> [entry]");
  process.exit(2);
}

await build({
  configFile: false,
  logLevel: "warn",
  build: {
    outDir: out,
    emptyOutDir: true,
    minify: true,
    target: "es2022",
    lib: {
      entry,
      formats: ["iife"],
      name: "playgroundOcamlToplevel",
      fileName: () => "toplevel.js",
    },
  },
});
