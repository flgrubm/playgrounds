/**
 * Bundles the toplevel worker's glue (./toplevel.ts, with `serve` from
 * packages/worker) into one classic script, `<out>/toplevel.js`.
 *
 *   node languages/ocaml/build.ts <out>
 */
import { join } from "node:path";
import { build } from "vite";

const [out] = process.argv.slice(2);
if (!out) {
  console.error("usage: build.ts <out>");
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
      entry: join(import.meta.dirname, "toplevel.ts"),
      formats: ["iife"],
      name: "playgroundOcamlToplevel",
      fileName: () => "toplevel.js",
    },
  },
});
