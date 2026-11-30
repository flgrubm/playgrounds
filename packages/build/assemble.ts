/**
 * A package's manifest from its source spec: the spec lists each variant's
 * files by path; this adds every file's sha256, size and compressed size
 * (brotli, what a reader downloads from a host that compresses), checks the
 * result against the schema, and writes `manifest.json`. `mkLanguage` runs
 * it (docs/plan.md D19); so do the tests, on fixtures.
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import { formatIssues, type Manifest, manifestSchema, validate } from "../protocol/index.ts";

type SourceVariant = Omit<Manifest["workers"][number]["variants"][number], "files"> & {
  files: string[];
};
export type ManifestSource = Omit<Manifest, "manifest" | "workers"> & {
  workers: (Omit<Manifest["workers"][number], "variants"> & { variants: SourceVariant[] })[];
};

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
  const manifest = {
    manifest: 1,
    ...source,
    workers: await Promise.all(
      source.workers.map(async (w) => ({
        ...w,
        variants: await Promise.all(
          w.variants.map(async (v) => ({ ...v, files: await Promise.all(v.files.map(entry)) })),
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
