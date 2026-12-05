/**
 * Builds the elements: `node packages/element/build.ts <out>` writes
 * `<out>/define.js` (registers the three elements as small shells) and
 * `<out>/index.js` (the classes), `<out>/highlight.js` (`highlight()`, no
 * engine and no Solid), `<out>/items.js` (items without a DOM) and `<out>/loader.js`
 * (`defineFrom()`, D88), with each element's implementation, the
 * editor, the language server client and the item views as chunks beside
 * them; `<out>/code-playground.js`, which defines the elements and re-exports
 * the other entries' exports (the old name of the one file); and `<out>/playground.css`, the
 * stylesheet a page links to colour `highlight()`'s HTML (D65); and
 * `<out>/static.css`, the static view's sheet (D80). Last, each lazy `import()` is
 * wrapped in the loader's guard and `<out>/chunks.json` lists every module's
 * SHA-384 and static imports (chunks.ts, D88).
 */
import { copyFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import solid from "@solidjs/vite-plugin";
import { build } from "vite";
import { guardDynamicImports, writeChunkTable } from "./chunks.ts";

export async function buildElement(out: string): Promise<void> {
  await build({
    configFile: false,
    logLevel: "warn",
    plugins: [solid()],
    // Module paths in the bundle stay under node_modules, never the store path it links to (D74).
    resolve: { preserveSymlinks: true },
    // The element's files sit in `element/` of the built directory: its packages are one level up.
    define: { __PLAYGROUNDS_BUILT__: "true" },
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: process.env["PG_NOMINIFY"] === undefined,
      target: "es2022",
      lib: {
        entry: {
          define: join(import.meta.dirname, "define.ts"),
          index: join(import.meta.dirname, "index.ts"),
          highlight: join(import.meta.dirname, "highlight.ts"),
          items: join(import.meta.dirname, "items-api.ts"),
          loader: join(import.meta.dirname, "loader.ts"),
        },
        formats: ["es"],
      },
      rollupOptions: {
        output: {
          entryFileNames: "[name].js",
          chunkFileNames: "[name]-[hash].js",
        },
      },
    },
  });
  await writeFile(
    join(out, "code-playground.js"),
    'import "./define.js";\nexport * from "./index.js";\nexport * from "./highlight.js";\nexport { itemsToMarkdown } from "./items.js";\n',
  );
  await copyFile(
    join(import.meta.dirname, "..", "solid", "playground.css"),
    join(out, "playground.css"),
  );
  await copyFile(join(import.meta.dirname, "static.css"), join(out, "static.css"));
  guardDynamicImports(out);
  writeChunkTable(out);
}

if (import.meta.main) {
  const [out] = process.argv.slice(2);
  if (!out) {
    console.error("usage: build.ts <out>");
    process.exit(2);
  }
  await buildElement(out);
}
