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
 *   node packages/build/site.ts <out> <base> <frames-dir> <element-dir> <package-dir>…
 */
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { rules, toCaddy, toHeadersFile, toNginx } from "../headers/index.ts";
import { formatIssues, manifestSchema, validate } from "../protocol/index.ts";

export interface SiteOptions {
  out: string;
  base: string;
  frames: string;
  element?: string;
  packages: string[];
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
    if (index.some((p) => p.id === id)) throw new Error(`two packages with the id ${id}`);
    const hash = createHash("sha256").update(text).digest("hex").slice(0, 12);
    const path = `packages/${id}.${hash}/`;
    await cp(dir, join(options.out, path), { recursive: true });
    index.push({ id, aliases, path });
  }
  await writeFile(
    join(options.out, "index.json"),
    `${JSON.stringify({ packages: index }, null, 2)}\n`,
  );

  const frames = Object.values(
    JSON.parse(framesJson) as Record<string, { path: string; header: string }>,
  );
  const list = rules({ base: options.base, frames });
  await mkdir(join(options.out, "headers"), { recursive: true });
  await writeFile(join(options.out, "headers", "_headers"), toHeadersFile(list));
  await writeFile(join(options.out, "headers", "nginx.conf"), toNginx(list));
  await writeFile(join(options.out, "headers", "Caddyfile"), toCaddy(list));
}

if (import.meta.main) {
  const [out, base, frames, element, ...packages] = process.argv.slice(2);
  if (!out || !base || !frames || element === undefined) {
    console.error("usage: site.ts <out> <base> <frames-dir> <element-dir|-> <package-dir>…");
    process.exit(2);
  }
  await assembleSite({ out, base, frames, ...(element === "-" ? {} : { element }), packages });
}
