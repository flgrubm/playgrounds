/**
 * A package's manifest from its source spec: the spec lists each variant's
 * files by path (a name in the last segment may hold one `*`, for a file
 * whose name the build chooses: `app.assets/*.wasm`); this adds every file's
 * sha256, size and compressed size
 * (brotli, what a reader downloads from a host that compresses), checks the
 * result against the schema, and writes `manifest.json`. `mkLanguage` runs
 * it (docs/plan.md D19); so do the tests, on fixtures.
 *
 * A file over `MAX_FILE_BYTES` is stored as parts: Cloudflare Workers static
 * assets refuse a larger file, and a site that serves the package from there
 * could not deploy it (docs/protocol.md §1). The file is replaced by
 * `<path>.part0`, `.part1`, … of at most `PART_BYTES` each, and its entry
 * lists them; the host joins them again.
 */
import { createHash } from "node:crypto";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import {
  type FileEntry,
  formatIssues,
  type Manifest,
  manifestSchema,
  validate,
} from "../protocol/index.ts";

type SourceVariant = Omit<Manifest["workers"][number]["variants"][number], "files"> & {
  files: string[];
};
/** The largest file a package may have: 25 MiB, what Cloudflare Workers static assets accept. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** The size of each part of a larger file: 24 MiB, under the limit. */
export const PART_BYTES = 24 * 1024 * 1024;

export type ManifestSource = Omit<Manifest, "manifest" | "workers"> & {
  workers: (Omit<Manifest["workers"][number], "variants"> & { variants: SourceVariant[] })[];
};

/** The paths a spec entry names: itself, or what its `*` matches (at least one file). */
export async function expand(dir: string, entry: string): Promise<string[]> {
  if (!entry.includes("*")) return [entry];
  const parent = dirname(entry);
  const [prefix = "", suffix = ""] = entry.slice(parent === "." ? 0 : parent.length + 1).split("*");
  const names = (await readdir(join(dir, parent === "." ? "" : parent)))
    .filter(
      (n) =>
        n.length >= prefix.length + suffix.length && n.startsWith(prefix) && n.endsWith(suffix),
    )
    .sort();
  if (names.length === 0) throw new Error(`${entry} matches no file`);
  return names.map((n) => (parent === "." ? n : `${parent}/${n}`));
}

const sizes = (bytes: Uint8Array) => ({
  hash: createHash("sha256").update(bytes).digest("hex"),
  bytes: bytes.byteLength,
  compressed: brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
  }).byteLength,
});

export async function assemble(dir: string, source: ManifestSource): Promise<Manifest> {
  // A file two variants share is read once: splitting removes it.
  const entries = new Map<string, Promise<FileEntry>>();
  const entry = (path: string) => {
    let known = entries.get(path);
    if (!known) {
      known = file(path);
      entries.set(path, known);
    }
    return known;
  };
  const file = async (path: string): Promise<FileEntry> => {
    const bytes = await readFile(join(dir, path));
    if (bytes.byteLength <= MAX_FILE_BYTES) return { path, ...sizes(bytes) };
    // Over the limit: written as parts, the original removed.
    const parts = [];
    for (let at = 0, n = 0; at < bytes.byteLength; at += PART_BYTES, n++) {
      const part = bytes.subarray(at, at + PART_BYTES);
      const partPath = `${path}.part${n}`;
      await writeFile(join(dir, partPath), part);
      parts.push({ path: partPath, ...sizes(part) });
    }
    await rm(join(dir, path));
    return {
      path,
      hash: sizes(bytes).hash,
      bytes: bytes.byteLength,
      compressed: parts.reduce((n, p) => n + p.compressed, 0),
      parts,
    };
  };
  const manifest = {
    manifest: 1,
    ...source,
    workers: await Promise.all(
      source.workers.map(async (w) => ({
        ...w,
        variants: await Promise.all(
          w.variants.map(async (v) => ({
            ...v,
            files: await Promise.all(
              (await Promise.all(v.files.map((f) => expand(dir, f)))).flat().map(entry),
            ),
          })),
        ),
      })),
    ),
  };
  const result = validate(manifestSchema, manifest);
  if (!result.ok) throw new Error(`the manifest is not valid:\n${formatIssues(result.issues)}`);
  await writeFile(join(dir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return result.value;
}

/** `node packages/build/assemble.ts <dir> <source.json>`: for the Nix build. */
if (import.meta.main) {
  const [dir, sourceFile] = process.argv.slice(2);
  if (!dir || !sourceFile) {
    console.error("usage: assemble.ts <package-dir> <source.json>");
    process.exit(2);
  }
  const source = JSON.parse(await readFile(sourceFile, "utf8")) as ManifestSource;
  await assemble(dir, source);
}
