/**
 * A playgrounds directory, ready to serve under a base path (docs/plan.md
 * D17, D19): the frame documents, the element, each language package in a
 * directory named by its content, the index, and the headers for every
 * host.
 *
 *   frames.json, frame/…               from packages/frame/build.ts
 *   element/code-playground.js         from packages/element/build.ts
 *   packages/<id>.<hash>/…             each package, renamed by its manifest's hash
 *   index.json                         { packages: [{ id, aliases, path }] }
 *   headers/_headers, nginx.conf, Caddyfile   rules(base) rendered
 *
 * Every id and alias names one package. With `precompress`, each file a
 * host would compress gets a brotli sibling `<file>.br`, for a server that
 * serves precompressed files (Caddy's `precompressed br`, nginx's
 * `brotli_static`); the headers enable that for Caddy and nginx.
 *
 *   node packages/build/site.ts [--precompress] <out> <base> <frames-dir> <element-dir|-> <package-dir>…
 */
import { createHash } from "node:crypto";
import { chmod, cp, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";
import { rules, toCaddy, toHeadersFile, toNginx } from "../headers/index.ts";
import { formatIssues, manifestSchema, validate } from "../protocol/index.ts";

export interface SiteOptions {
  out: string;
  base: string;
  frames: string;
  element?: string;
  packages: string[];
  /** Write `<file>.br` beside each file a host would compress. */
  precompress?: boolean;
}

/**
 * Extensions of the files hosts compress (Cloudflare's list), as
 * `assemble`'s `HOST_COMPRESSED`: `assemble` stores any other file gzipped
 * already. A part (`<file>.part<N>`) counts by its file's extension.
 */
const COMPRESSIBLE = /\.(js|mjs|json|wasm|html|css|svg|txt|map)(\.part\d+)?$/i;

const brotli = promisify(brotliCompress);

/** Every file under `dir`, as paths relative to it. */
async function files(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries.filter((e) => e.isFile()).map((e) => relative(dir, join(e.parentPath, e.name)));
}

/** Writes `<file>.br` beside each compressible file under `dir`, when brotli shrinks it. */
export async function precompress(dir: string): Promise<string[]> {
  const written: string[] = [];
  const todo = (await files(dir)).filter((f) => COMPRESSIBLE.test(f));
  // A package copied from the Nix store keeps its read-only directories.
  for (const parent of new Set(todo.map((f) => join(dir, f, "..")))) {
    const { mode } = await stat(parent);
    if (!(mode & 0o200)) await chmod(parent, mode | 0o200);
  }
  // zlib's asynchronous calls run on libuv's thread pool: a few at a time.
  const next = async (): Promise<void> => {
    const file = todo.shift();
    if (file === undefined) return;
    const bytes = await readFile(join(dir, file));
    const compressed = await brotli(bytes, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 11,
        [constants.BROTLI_PARAM_LGWIN]: 24,
        [constants.BROTLI_PARAM_SIZE_HINT]: bytes.byteLength,
      },
    });
    if (compressed.byteLength < bytes.byteLength) {
      await writeFile(join(dir, `${file}.br`), compressed);
      written.push(file);
    }
    return next();
  };
  await Promise.all(Array.from({ length: 4 }, next));
  return written.sort();
}

/** Throws unless every id and alias names one package. */
export function checkNames(packages: readonly { id: string; aliases: readonly string[] }[]): void {
  const owner = new Map<string, string>();
  for (const { id, aliases } of packages)
    for (const name of new Set([id, ...aliases])) {
      const other = owner.get(name);
      if (other === undefined) owner.set(name, id);
      else if (name === id && other === id) throw new Error(`two packages with the id ${id}`);
      else throw new Error(`${name} names two packages: ${other} and ${id}`);
    }
}

export async function assembleSite(options: SiteOptions): Promise<void> {
  await mkdir(join(options.out, "packages"), { recursive: true });
  await cp(join(options.frames, "frame"), join(options.out, "frame"), { recursive: true });
  const framesJson = await readFile(join(options.frames, "frames.json"), "utf8");
  await writeFile(join(options.out, "frames.json"), framesJson);
  if (options.element) await cp(options.element, join(options.out, "element"), { recursive: true });

  const index: { id: string; aliases: string[]; path: string }[] = [];
  for (const dir of options.packages) {
    const text = await readFile(join(dir, "manifest.json"), "utf8");
    const result = validate(manifestSchema, JSON.parse(text));
    if (!result.ok) throw new Error(`${dir}: ${formatIssues(result.issues)}`);
    const { id, aliases } = result.value;
    checkNames([...index, { id, aliases }]);
    const hash = createHash("sha256").update(text).digest("hex").slice(0, 12);
    const path = `packages/${id}.${hash}/`;
    // Dereferencing: `renamePackage` links its files (modules/engine-lib.nix).
    await cp(dir, join(options.out, path), { recursive: true, dereference: true });
    index.push({ id, aliases, path });
  }
  await writeFile(
    join(options.out, "index.json"),
    `${JSON.stringify({ packages: index }, null, 2)}\n`,
  );

  const frames = Object.values(
    JSON.parse(framesJson) as Record<string, { path: string; header: string }>,
  );
  const list = rules({
    base: options.base,
    frames,
    ...(options.precompress ? { precompressed: true } : {}),
  });
  await mkdir(join(options.out, "headers"), { recursive: true });
  await writeFile(join(options.out, "headers", "_headers"), toHeadersFile(list));
  await writeFile(join(options.out, "headers", "nginx.conf"), toNginx(list));
  await writeFile(join(options.out, "headers", "Caddyfile"), toCaddy(list));
  if (options.precompress) await precompress(options.out);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const flag = args[0] === "--precompress";
  const [out, base, frames, element, ...packages] = flag ? args.slice(1) : args;
  if (!out || !base || !frames || element === undefined) {
    console.error(
      "usage: site.ts [--precompress] <out> <base> <frames-dir> <element-dir|-> <package-dir>…",
    );
    process.exit(2);
  }
  await assembleSite({
    out,
    base,
    frames,
    ...(element === "-" ? {} : { element }),
    packages,
    ...(flag ? { precompress: true } : {}),
  });
}
