/**
 * Built directories for the tests of this directory and of the serving and
 * verifying code beside it: the conformance kit's echo package, assembled,
 * and frame documents that are only text.
 */
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { documentFor, policies } from "../frame/build.ts";
import { assemble, type ManifestSource } from "./assemble.ts";
import { assembleSite, type SiteOptions } from "./site.ts";

/** A frames directory as `packages/frame/build.ts` writes it, with placeholder documents. */
export async function fakeFrames(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "frames-"));
  const csp = {
    ...policies("AAAA"),
    render: { meta: "default-src 'none'", header: "default-src 'none'; sandbox allow-scripts" },
  };
  const entries: Record<string, { path: string; meta: string; header: string }> = {};
  for (const [policy, c] of Object.entries(csp)) {
    const path = `frame/${policy}/${policy.padEnd(12, "0")}.html`;
    await mkdir(join(dir, "frame", policy), { recursive: true });
    await writeFile(join(dir, path), documentFor(`/* ${policy} */`, c.meta));
    entries[policy] = { path, ...c };
  }
  await writeFile(join(dir, "frames.json"), JSON.stringify(entries));
  return dir;
}

/** The echo package, assembled in a new directory, with its source spec. */
export async function echoPackage(
  change: (source: ManifestSource) => void = () => {},
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "echo-"));
  await cp(join(import.meta.dirname, "..", "conformance", "fixtures", "echo"), dir, {
    recursive: true,
  });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  change(source);
  await assemble(dir, source);
  return dir;
}

/** A playgrounds directory of the echo package; the directory's path. */
export async function echoDirectory(options: Partial<SiteOptions> = {}): Promise<string> {
  const out = await mkdtemp(join(tmpdir(), "directory-"));
  await assembleSite({
    out,
    frames: await fakeFrames(),
    packages: [await echoPackage()],
    ...options,
  });
  return out;
}
