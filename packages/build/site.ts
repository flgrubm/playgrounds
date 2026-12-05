/**
 * A playgrounds directory (docs/plan.md D17, D19, D68): the frame documents,
 * the element, each language package, its files stored once, an index, and
 * the headers as data. It has no base: every URL is relative to `index.json`,
 * so one build serves under any path.
 *
 *   index.json                   version 2 (protocol/directory.ts): packages, frames, blobs
 *   messages/<tag>.js            a message catalogue (D81), listed in index.json with its hash
 *   blobs/<sha256>.<ext>         every worker file and part, once, immutable
 *   packages/<id>.<hash>/…       each package without its worker files: manifest,
 *                                grammar, renderers, examples (named by the manifest's hash)
 *   frame/<policy>/<hash>.html   from packages/frame/build.ts
 *   element/…                    from packages/element/build.ts
 *   headers.json                 the rules as data (packages/headers)
 *   headers/_headers, nginx.conf, Caddyfile   only when a base is given
 *
 * A file two packages or variants share is one blob, and a changed example
 * moves only its package's directory, not the engine's files.
 *
 * Every id and alias names one package. With `precompress`, each file a
 * host would compress gets a brotli sibling `<file>.br`, for a server that
 * serves precompressed files (Caddy's `precompressed br`, nginx's
 * `brotli_static`); the headers enable that for Caddy and nginx.
 *
 *   node packages/build/site.ts [--precompress] [--base <base>] [--messages <dir>] <out> <frames-dir> <element-dir|-> <package-dir>…
 */
import { createHash } from "node:crypto";
import { chmod, copyFile, cp, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";
import {
  headersData,
  normaliseBase,
  rulesFor,
  toCaddy,
  toHeadersFile,
  toNginx,
} from "../headers/index.ts";
import {
  blobName,
  type Catalogue,
  checkCatalogue,
  type DirectoryIndex,
  formatIssues,
  type IndexPackage,
  type Manifest,
  manifestSchema,
  validate,
} from "../protocol/index.ts";

export interface SiteOptions {
  out: string;
  /** Where the site will serve it: also renders `headers/` for that base. Without it, none. */
  base?: string;
  frames: string;
  element?: string;
  packages: string[];
  /** Write `<file>.br` beside each file a host would compress. */
  precompress?: boolean;
  /** The framework's version, for `index.json`. */
  version?: string;
  /**
   * A directory of message catalogues, `<tag>.json` each (D81): written as
   * `messages/<tag>.js` and listed in `index.json` with their hashes, for the
   * elements to load when a page speaks that language. Each is checked.
   */
  messages?: string;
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

/** Every stored piece of a manifest's workers: its path in the package, the file's path, and its hash. */
export function pieces(manifest: Manifest): { path: string; file: string; hash: string }[] {
  return manifest.workers.flatMap((w) =>
    w.variants.flatMap((v) =>
      v.files.flatMap((f) =>
        (f.parts ?? [{ path: f.path, hash: f.hash }]).map((p) => ({
          path: p.path,
          file: f.path,
          hash: p.hash,
        })),
      ),
    ),
  );
}

/** The index's entry for a package: what a host shows before it loads the manifest. */
export function indexEntry(manifest: Manifest, path: string): IndexPackage {
  const count = Math.max(...manifest.workers.map((w) => w.variants.length));
  // The i-th way to run: each worker's i-th variant, or its last (the engine's choice).
  const variants = Array.from({ length: count }, (_, i) => {
    const chosen = manifest.workers.map((w) => w.variants[Math.min(i, w.variants.length - 1)]);
    const all = chosen.flatMap((v) => v?.files ?? []);
    return {
      runtime: chosen.some((v) => v?.runtime === "wasm") ? ("wasm" as const) : ("js" as const),
      probes: [...new Set(chosen.flatMap((v) => v?.probes ?? []))],
      bytes: all.reduce((n, f) => n + f.compressed, 0),
      runBytes: all.filter((f) => !f.lazy).reduce((n, f) => n + f.compressed, 0),
    };
  });
  return {
    id: manifest.id,
    name: manifest.name,
    aliases: manifest.aliases,
    path,
    license: manifest.license,
    outputs: manifest.outputs.map(({ id, title, triggers }) => ({ id, title, triggers })),
    variants,
  };
}

/**
 * Writes `messages/<tag>.js` for each `<tag>.json` in `dir`: `export default`
 * of the catalogue, so a bundler can import it and the page can read it as
 * text. Returns the index's `messages` entries.
 */
export async function writeMessages(
  dir: string,
  out: string,
): Promise<NonNullable<DirectoryIndex["messages"]>> {
  const listed: NonNullable<DirectoryIndex["messages"]> = {};
  await mkdir(join(out, "messages"), { recursive: true });
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".json")).sort()) {
    const tag = name.slice(0, -".json".length);
    const catalogue = JSON.parse(await readFile(join(dir, name), "utf8")) as Catalogue;
    const problems = checkCatalogue(catalogue);
    if (catalogue.$lang !== tag) problems.push(`$lang is "${catalogue.$lang}", not "${tag}"`);
    if (problems.length > 0) throw new Error(`${name}: ${problems.join("; ")}`);
    const text = `export default ${JSON.stringify(catalogue)};\n`;
    await writeFile(join(out, "messages", `${tag}.js`), text);
    listed[tag] = {
      path: `messages/${tag}.js`,
      hash: createHash("sha256").update(text).digest("hex"),
    };
  }
  return listed;
}

export async function assembleSite(options: SiteOptions): Promise<void> {
  const { out } = options;
  await mkdir(join(out, "packages"), { recursive: true });
  await mkdir(join(out, "blobs"), { recursive: true });
  await cp(join(options.frames, "frame"), join(out, "frame"), { recursive: true });
  const frameEntries = JSON.parse(
    await readFile(join(options.frames, "frames.json"), "utf8"),
  ) as Record<"wasm" | "eval" | "plain" | "render", { path: string; header: string }>;
  if (options.element) await cp(options.element, join(out, "element"), { recursive: true });

  const entries: IndexPackage[] = [];
  for (const dir of options.packages) {
    const text = await readFile(join(dir, "manifest.json"), "utf8");
    const result = validate(manifestSchema, JSON.parse(text));
    if (!result.ok) throw new Error(`${dir}: ${formatIssues(result.issues)}`);
    const manifest = result.value;
    checkNames([...entries, manifest]);
    const stored = pieces(manifest);
    const hash = createHash("sha256").update(text).digest("hex").slice(0, 12);
    const path = `packages/${manifest.id}.${hash}/`;
    const worker = new Set(stored.map((p) => p.path));
    // Dereferencing: `renamePackage` links its files (modules/engine-lib.nix).
    // The worker files go to `blobs/`, not into the package's directory.
    await cp(dir, join(out, path), {
      recursive: true,
      dereference: true,
      filter: (source) => !worker.has(relative(dir, source).split(sep).join("/")),
    });
    for (const piece of stored) {
      const source = join(dir, piece.path);
      const digest = createHash("sha256")
        .update(await readFile(source))
        .digest("hex");
      if (digest !== piece.hash)
        throw new Error(
          `${manifest.id}: ${piece.path} is not the file the manifest lists (sha256 differs)`,
        );
      const target = join(out, "blobs", blobName(piece.hash, piece.file));
      if (!(await stat(target).catch(() => undefined))) await copyFile(source, target);
    }
    entries.push(indexEntry(manifest, path));
  }

  const messages = options.messages ? await writeMessages(options.messages, out) : undefined;

  const frames = Object.fromEntries(
    Object.entries(frameEntries).map(([policy, f]) => [policy, f.path]),
  ) as DirectoryIndex["frames"];
  const base = options.base === undefined ? undefined : normaliseBase(options.base);
  const index: DirectoryIndex = {
    playgrounds: 2,
    ...(options.version === undefined ? {} : { version: options.version }),
    blobs: "blobs/",
    packages: entries,
    ...(messages && Object.keys(messages).length > 0 ? { messages } : {}),
    frames,
    ...(base === undefined ? {} : { headers: { base } }),
  };
  await writeFile(join(out, "index.json"), `${JSON.stringify(index, null, 2)}\n`);

  const data = headersData({
    frames: Object.fromEntries(
      Object.entries(frameEntries).map(([policy, f]) => [policy, { header: f.header }]),
    ),
    ...(options.precompress ? { precompressed: true } : {}),
  });
  await writeFile(join(out, "headers.json"), `${JSON.stringify(data, null, 2)}\n`);
  if (base !== undefined) {
    const list = rulesFor(data, { base });
    await mkdir(join(out, "headers"), { recursive: true });
    await writeFile(join(out, "headers", "_headers"), toHeadersFile(list));
    await writeFile(join(out, "headers", "nginx.conf"), toNginx(list));
    await writeFile(join(out, "headers", "Caddyfile"), toCaddy(list));
  }
  if (options.precompress) await precompress(out);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  let precompressed = false;
  let base: string | undefined;
  let messages: string | undefined;
  for (;;) {
    if (args[0] === "--precompress") {
      precompressed = true;
      args.shift();
    } else if (args[0] === "--base") {
      args.shift();
      base = args.shift();
    } else if (args[0] === "--messages") {
      args.shift();
      messages = args.shift();
    } else break;
  }
  const [out, frames, element, ...packages] = args;
  if (!out || !frames || element === undefined) {
    console.error(
      "usage: site.ts [--precompress] [--base <base>] [--messages <dir>] <out> <frames-dir> <element-dir|-> <package-dir>…",
    );
    process.exit(2);
  }
  const root = JSON.parse(
    await readFile(join(dirname(import.meta.filename), "..", "..", "package.json"), "utf8").catch(
      () => "{}",
    ),
  ) as { version?: string };
  await assembleSite({
    out,
    ...(base === undefined ? {} : { base }),
    frames,
    ...(element === "-" ? {} : { element }),
    packages,
    ...(messages === undefined ? {} : { messages }),
    ...(precompressed ? { precompress: true } : {}),
    ...(root.version === undefined ? {} : { version: root.version }),
  });
}
