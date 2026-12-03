/**
 * Builds `<code-playground>` into one ES module, Solid and the core
 * included: `node packages/element/build.ts <out>` writes
 * `<out>/code-playground.js`, and `<out>/playground.css`, the stylesheet
 * a page links to colour `highlight()`'s HTML (D65).
 */
import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";
import solid from "@solidjs/vite-plugin";

export async function buildElement(out: string): Promise<void> {
  await build({
    configFile: false,
    logLevel: "warn",
    plugins: [solid()],
    build: {
      outDir: out,
      emptyOutDir: false,
      minify: true,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, "index.tsx"),
        formats: ["es"],
        fileName: () => "code-playground.js",
      },
    },
  });
  await copyFile(
    join(import.meta.dirname, "..", "solid", "playground.css"),
    join(out, "playground.css"),
  );
}

if (import.meta.main) {
  const [out] = process.argv.slice(2);
  if (!out) {
    console.error("usage: build.ts <out>");
    process.exit(2);
  }
  await buildElement(out);
}
