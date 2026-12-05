/**
 * Finishes the workers' npm package (docs/plan.md D77) in a directory that
 * `tsc -p tsconfig.npm-workers.json` filled with `protocol/` and `worker/`:
 * the package `code-playgrounds` with only `code-playgrounds/protocol` and
 * `code-playgrounds/worker`, what a language's workers import. Its JavaScript
 * is that of the full package (packages/build/npm.ts), byte for byte, so a
 * language's bundle is the same from either (the declaration files list the
 * same members in another order). It holds only the layer under MIT OR
 * Apache-2.0 (D73) and no stylesheet, element or other framework file, so a
 * change to those leaves a language built from it alone.
 *
 *   node packages/build/npm-workers.ts <dir>
 */
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const [dir] = process.argv.slice(2);
if (!dir) {
  console.error("usage: npm-workers.ts <dir>");
  process.exit(2);
}
const root = join(import.meta.dirname, "..", "..");
const repo = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as {
  playgrounds: { version: string };
  description: string;
  keywords: string[];
  repository: unknown;
};

const manifest = {
  name: "code-playgrounds",
  version: repo.playgrounds.version,
  description: repo.description,
  keywords: repo.keywords,
  license: "MIT OR Apache-2.0",
  repository: repo.repository,
  type: "module",
  // What the full package declares for these files: a bundler drops what a
  // worker does not use, so a language's bundle is the same from either.
  sideEffects: false,
  exports: {
    "./protocol": "./protocol/index.js",
    "./worker": "./worker/index.js",
  },
};
await writeFile(join(dir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
await mkdir(join(dir, "LICENSES"), { recursive: true });
for (const id of ["MIT", "Apache-2.0"])
  await copyFile(join(root, "LICENSES", `${id}.txt`), join(dir, "LICENSES", `${id}.txt`));
await writeFile(
  join(dir, "README.md"),
  `# code-playgrounds, the workers' part

\`code-playgrounds/protocol\` (the package protocol: manifest, JSON-RPC, \`playground/*\`)
and \`code-playgrounds/worker\` (\`serve()\`, for a language's worker written in TypeScript):
the part of the framework a language's own build imports. Both are MIT OR Apache-2.0
(\`LICENSES/\`). The full package is built from
https://github.com/playgroundkit/code-playgrounds.
`,
);
