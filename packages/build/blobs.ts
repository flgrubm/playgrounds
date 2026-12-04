/**
 * A package of a built directory as the conformance kit's host runs it
 * (docs/plan.md D68): a directory with the worker files at their own paths,
 * since a module worker imports its siblings by relative URL. The built
 * directory keeps them in `blobs/`, so this links each from there (a copy
 * where a link is not possible) beside a copy of the package's other files.
 * The build-time step uses it (./precompute.ts).
 */
import { copyFile, cp, link, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { blobName, formatIssues, manifestSchema, validate } from "../protocol/index.ts";
import { pieces } from "./site.ts";

/** Fills `target` with the package at `path` of the directory `playgrounds`. */
export async function materialize(
  playgrounds: string,
  path: string,
  target: string,
): Promise<void> {
  const source = join(playgrounds, path);
  await cp(source, target, { recursive: true, dereference: true });
  const result = validate(
    manifestSchema,
    JSON.parse(await readFile(join(source, "manifest.json"), "utf8")),
  );
  if (!result.ok) throw new Error(`${path}: ${formatIssues(result.issues)}`);
  for (const piece of pieces(result.value)) {
    const blob = join(playgrounds, "blobs", blobName(piece.hash, piece.file));
    const destination = join(target, piece.path);
    await mkdir(dirname(destination), { recursive: true });
    await link(blob, destination).catch(() => copyFile(blob, destination));
  }
}
