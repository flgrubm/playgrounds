/**
 * Builds `stdlib.json`, the file system Koka's compiler and language server
 * work in (./engine.ts has its layout): the standard library's sources, the
 * package's own modules, and every one of them precompiled. Run by
 * modules/languages/koka.nix:
 *
 *   node stdlib.ts KOKA_WASM KOKA_LIB MODULES_DIR VERSION OUT
 *
 * KOKA_LIB is Koka's `lib/` (the standard library's sources and toc.kk, the
 * table of its modules); MODULES_DIR holds the package's own modules, a `.kk`
 * file per module at its path ("my/lib.kk"), or is empty.
 *
 * The modules are precompiled by the compiler the page runs, here in Node.js:
 * one compile of a program that imports every module of toc.kk and every
 * module of MODULES_DIR. Its build directory then holds each module's
 * interface (.kki) and JavaScript (.mjs), which go to lib/js-debug/, where
 * the compiler loads them instead of compiling them again, so that a run
 * in a browser compiles only the program (about a second). The sources stay
 * too: the compiler finds a module by its source first.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { compile } from "./engine.ts";

const [wasmPath, kokaLib, modulesDir, version, out] = process.argv.slice(2);
if (!wasmPath || !kokaLib || !modulesDir || !version || !out)
  throw new Error("usage: stdlib.ts KOKA_WASM KOKA_LIB MODULES_DIR VERSION OUT");

/** The files under `dir` whose name passes `keep`, by path relative to `root`. */
function collect(
  root: string,
  dir: string,
  keep: (name: string) => boolean,
  files: Map<string, string>,
) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) collect(root, path, keep, files);
    else if (keep(entry.name)) files.set(relative(root, path), readFileSync(path, "utf8"));
  }
  return files;
}

// Sources: the standard library's Koka and the JavaScript its externals
// include; the package's modules at the root.
const sources = collect(kokaLib, join(kokaLib, "std"), (n) => /\.(kk|js)$/.test(n), new Map());
const files = new Map([...sources].map(([path, text]) => [`share/lib/${path}`, text]));
const own = collect(modulesDir, modulesDir, (n) => n.endsWith(".kk"), new Map());
for (const [path, text] of own) files.set(path, text);

// std/core and std/core/types are imported by every module implicitly;
// importing them by name as well makes `()` ambiguous in the generated main.
const stdModules = [
  ...readFileSync(join(kokaLib, "toc.kk"), "utf8").matchAll(/^pub import (\S+)/gm),
]
  .map((m) => m[1] as string)
  .filter((m) => m !== "std/core" && m !== "std/core/types");
const ownModules = [...own.keys()].map((p) => p.replace(/\.kk$/, ""));
const program = `${[...stdModules, ...ownModules].map((m) => `import ${m}\n`).join("")}\npub fun main()\n  ()\n`;

const module = await WebAssembly.compile(readFileSync(wasmPath));
const started = performance.now();
const result = compile(
  module,
  new Map([...files].map(([path, text]) => [path, new TextEncoder().encode(text)])),
  "main",
  program,
);
if (!result.success) {
  console.error(result.log.slice(-40).join("\n"));
  console.error(result.errors.join("\n"));
  throw new Error("precompiling the standard library failed");
}
let count = 0;
for (const [name, text] of result.output) {
  if (!/\.(kki|mjs)$/.test(name) || /^main(_at_main)?\./.test(name)) continue;
  files.set(`lib/js-debug/${name}`, text);
  count++;
}
for (const m of ownModules) {
  const name = `${m.replaceAll("-", "_dash_").replaceAll("/", "_")}.kki`;
  if (!files.has(`lib/js-debug/${name}`)) throw new Error(`no precompiled interface ${name}`);
}
console.error(
  `precompiled ${count} files (${stdModules.length} + ${ownModules.length} modules imported) in ${Math.round(performance.now() - started)} ms`,
);

writeFileSync(out, JSON.stringify({ version, files: Object.fromEntries([...files].sort()) }));
