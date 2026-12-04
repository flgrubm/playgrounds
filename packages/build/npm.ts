/**
 * Finishes the npm package `code-playgrounds` (docs/plan.md D35) in a directory
 * that `tsc -p tsconfig.npm.json` filled with the compiled framework: writes
 * its package.json, and copies the stylesheet, the licence and a README.
 *
 *   node packages/build/npm.ts <dir>
 *
 * The package is JavaScript with types, the Solid components as JSX for the
 * site's Solid plugin to compile (the `solid` export condition). Packages a
 * page must hold once (Solid and its web renderer, CodeMirror, Lezer) are
 * peer dependencies; the rest are dependencies. Versions are this
 * repository's, as ranges.
 */
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const [dir] = process.argv.slice(2);
if (!dir) {
  console.error("usage: npm.ts <dir>");
  process.exit(2);
}
const root = join(import.meta.dirname, "..", "..");
const repo = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as {
  version: string;
  description: string;
  keywords: string[];
  license: string;
  repository: unknown;
  dependencies: Record<string, string>;
};

const shared = (name: string) =>
  name === "solid-js" ||
  name === "@solidjs/web" ||
  name.startsWith("@codemirror/") ||
  name.startsWith("@lezer/");
const range = (version: string) => `^${version}`;
const pick = (keep: (name: string) => boolean) =>
  Object.fromEntries(
    Object.entries(repo.dependencies)
      .filter(([name]) => keep(name))
      .map(([name, version]) => [name, range(version)]),
  );

const manifest = {
  name: "code-playgrounds",
  version: repo.version,
  description: repo.description,
  keywords: repo.keywords,
  license: repo.license,
  repository: repo.repository,
  type: "module",
  customElements: "./element/custom-elements.json",
  sideEffects: ["*.css", "./element/define.js"],
  bin: { playgrounds: "./build/cli.js" },
  exports: {
    "./protocol": "./protocol/index.js",
    "./core": "./core/index.js",
    "./element": { types: "./element/index.d.ts", default: "./element/index.js" },
    "./element/define": { types: "./element/define.d.ts", default: "./element/define.js" },
    "./highlight": { types: "./element/highlight.d.ts", default: "./element/highlight.js" },
    "./items": { types: "./element/items-api.d.ts", default: "./element/items.js" },
    "./solid": { solid: "./solid/index.js", default: "./solid/index.js" },
    "./solid/playground.css": "./solid/playground.css",
    "./headers": "./headers/index.js",
    "./serve": "./serve/index.js",
    "./build": "./build/index.js",
    "./astro": "./astro/index.js",
    "./precompute": "./build/precompute.js",
    "./exercises": "./conformance/exercises.js",
    "./conformance": "./conformance/index.js",
    "./worker": "./worker/index.js",
    "./testing": "./testing/index.js",
  },
  peerDependencies: pick(shared),
  dependencies: pick((name) => !shared(name)),
};
await writeFile(join(dir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
await copyFile(
  join(root, "packages", "solid", "playground.css"),
  join(dir, "solid", "playground.css"),
);
await copyFile(
  join(root, "packages", "element", "custom-elements.json"),
  join(dir, "element", "custom-elements.json"),
);
await copyFile(join(root, "LICENSE"), join(dir, "LICENSE"));
await writeFile(
  join(dir, "README.md"),
  `# code-playgrounds

The framework of in-browser code playgrounds, for a site's own build. Exports:
\`code-playgrounds/solid\` (components) and \`/solid/playground.css\`,
\`code-playgrounds/element\` and \`/element/define\`, \`code-playgrounds/highlight\`,
\`code-playgrounds/items\`, \`code-playgrounds/core\`, \`code-playgrounds/protocol\`,
\`code-playgrounds/astro\` (the Astro integration), \`code-playgrounds/headers\` (headers as
data), \`code-playgrounds/serve\` (a built directory's server), \`code-playgrounds/build\`
(the build and the site verifier), \`code-playgrounds/precompute\` (outputs computed at build
time), \`code-playgrounds/exercises\`, \`code-playgrounds/conformance\` (what a language's
own checks use to drive its workers under Node.js), \`code-playgrounds/worker\` (\`serve()\`
for a language's worker written in TypeScript) and \`code-playgrounds/testing\`. The
\`playgrounds\` command (\`check\`, \`exercises\`, \`precompute\`, \`compose\`, \`headers\`,
\`verify\`, \`serve\`) is its bin. Built from
https://github.com/playgroundkit/code-playgrounds, whose README says how to use it ("In an npm build").
`,
);
