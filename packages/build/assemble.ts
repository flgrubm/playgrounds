/**
 * A package's manifest from its source spec: the spec lists each variant's
 * files by path (a name in the last segment may hold one `*`, for a file
 * whose name the build chooses: `app.assets/*.wasm`); this adds every file's
 * sha256, size and compressed size
 * (brotli, what a reader downloads from a host that compresses), checks the
 * result against the schema, and writes `manifest.json`. `mkLanguage` runs
 * it (docs/plan.md D19); so do the tests, on fixtures.
 *
 * A file over `MAX_FILE_BYTES` fails the build: Cloudflare Workers static
 * assets refuse a larger file, and a site that serves the package from there
 * could not deploy it (docs/protocol.md §1). The spec's `oversize` lists the
 * paths of known violations, which the build then allows.
 */
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import { formatIssues, type Manifest, manifestSchema, validate } from "../protocol/index.ts";

type SourceVariant = Omit<Manifest["workers"][number]["variants"][number], "files"> & {
  files: string[];
};
/** The largest file a package may have: 25 MiB, what Cloudflare Workers static assets accept. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export type ManifestSource = Omit<Manifest, "manifest" | "workers"> & {
  /** Paths of files known to be over `MAX_FILE_BYTES`: allowed. */
  oversize?: string[];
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

export async function assemble(dir: string, source: ManifestSource): Promise<Manifest> {
  const entry = async (path: string) => {
    const bytes = await readFile(join(dir, path));
    return {
      path,
      hash: createHash("sha256").update(bytes).digest("hex"),
      bytes: bytes.byteLength,
      compressed: brotliCompressSync(bytes, {
        params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
      }).byteLength,
    };
  };
  const { oversize = [], ...rest } = source;
  const manifest = {
    manifest: 1,
    ...rest,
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
  const sizes = manifest.workers.flatMap((w) => w.variants.flatMap((v) => v.files));
  const tooBig = [
    ...new Map(
      sizes
        .filter((f) => f.bytes > MAX_FILE_BYTES && !oversize.includes(f.path))
        .map((f) => [f.path, f]),
    ).values(),
  ];
  if (tooBig.length > 0) {
    throw new Error(
      `${tooBig.map((f) => `${f.path} is ${f.bytes} bytes (${(f.bytes / 1048576).toFixed(1)} MiB)`).join(", ")}: over the limit of ${MAX_FILE_BYTES} bytes (25 MiB) that Cloudflare Workers static assets accept; split it into smaller files`,
    );
  }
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
