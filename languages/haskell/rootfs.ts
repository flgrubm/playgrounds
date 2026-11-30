/**
 * Splits GHC's unpacked root file system (the published `rootfs.tar.zst`,
 * extracted) into what the Haskell package ships:
 *
 *   so/<name>.so   every WebAssembly library, a file of its own, so that the
 *                  worker can compile it from the download without copying it
 *                  into memory first
 *   rootfs.pack    every other file, one after another
 *   rootfs.json    `{ libs: { "/tmp/clib/libc.so": "so/libc.so", … },
 *                    files: [{ path, offset, length }, …] }`: where each
 *                  one goes in the worker's file system (paths absolute)
 *
 * Files a playground never reads are left out (`EXCLUDE`).
 *
 *   node languages/haskell/rootfs.ts <unpacked-root> <out-dir>
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

/**
 * Interface files of the `ghc` package (the compiler's own modules, 37 MB):
 * only a program that imports `GHC.*` reads them. The library itself stays:
 * the driver is linked against it.
 */
const EXCLUDE = /^\/tmp\/hslib\/lib\/[^/]+\/ghc-\d[^/]*-inplace\//;

const [root, out] = process.argv.slice(2);
if (!root || !out) throw new Error("usage: rootfs.ts <unpacked-root> <out-dir>");

function* walk(prefix = ""): Generator<string> {
  for (const name of readdirSync(join(root as string, prefix)).sort()) {
    const path = `${prefix}/${name}`;
    if (statSync(join(root as string, path)).isDirectory()) yield* walk(path);
    else yield path;
  }
}

mkdirSync(join(out, "so"), { recursive: true });
const libs: Record<string, string> = {};
const files: { path: string; offset: number; length: number }[] = [];
const chunks: Buffer[] = [];
let offset = 0;
for (const path of walk()) {
  if (EXCLUDE.test(path)) continue;
  const bytes = readFileSync(join(root, path));
  if (path.endsWith(".so")) {
    const file = `so/${basename(path)}`;
    if (Object.values(libs).includes(file)) throw new Error(`two libraries named ${file}`);
    libs[path] = file;
    writeFileSync(join(out, file), bytes);
  } else {
    files.push({ path, offset, length: bytes.length });
    chunks.push(bytes);
    offset += bytes.length;
  }
}
writeFileSync(join(out, "rootfs.pack"), Buffer.concat(chunks));
writeFileSync(join(out, "rootfs.json"), `${JSON.stringify({ libs, files })}\n`);
console.log(`${Object.keys(libs).length} libraries, ${files.length} files, ${offset} bytes packed`);
