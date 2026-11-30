/**
 * Builds what the e2e tests serve, into `.cache/e2e` (or the given
 * directory): the frame documents, the test packages (assembled with their
 * manifests), and the harness page with its bundled script.
 *
 *   node tests/prepare.ts [out]
 */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";
import { assemble, type ManifestSource } from "../packages/build/assemble.ts";
import { buildElement } from "../packages/element/build.ts";
import { buildFrames } from "../packages/frame/build.ts";

const root = join(import.meta.dirname, "..");
const out = process.argv[2] ?? join(root, ".cache", "e2e");

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await buildFrames(out);

const packages: Record<string, string> = {
  echo: join(root, "packages", "conformance", "fixtures", "echo"),
  escape: join(root, "tests", "packages", "escape"),
};
const index: { id: string; aliases: string[]; path: string }[] = [];
for (const [id, dir] of Object.entries(packages)) {
  const target = join(out, "packages", id);
  await cp(dir, target, { recursive: true });
  const source = JSON.parse(await readFile(join(target, "source.json"), "utf8")) as ManifestSource;
  await assemble(target, source);
  index.push({ id, aliases: source.aliases, path: `packages/${id}/` });
}
await writeFile(join(out, "index.json"), `${JSON.stringify({ packages: index }, null, 2)}\n`);

await buildElement(join(out, "element"));
await writeFile(
  join(out, "element.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds element test</title>',
    '<script type="module" src="/element/code-playground.js"></script></head>',
    "<body><main>",
    '<code-playground id="first" language="echo" base="/">',
    '  echo "one"',
    "</code-playground>",
    '<code-playground id="second" language="echo" base="/">',
    '  echo "two"',
    "  !wrong",
    "</code-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

await build({
  configFile: false,
  logLevel: "warn",
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: false,
    target: "es2022",
    lib: {
      entry: join(root, "tests", "pages", "harness.ts"),
      formats: ["es"],
      fileName: () => "harness.js",
    },
  },
});
await writeFile(
  join(out, "index.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds e2e harness</title>',
    '<script type="module" src="/harness.js"></script></head>',
    "<body><main><h1>Playgrounds e2e harness</h1></main></body>",
    "</html>",
    "",
  ].join("\n"),
);
console.log(`prepared ${out}`);
