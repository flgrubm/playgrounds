/**
 * The graph of a built `element/` directory and the table that pins it
 * (docs/plan.md D88). The build writes `chunks.json` beside the chunks: each module's
 * SHA-384 (a Subresource Integrity value) and the files it imports statically.
 * `loader.ts` reads it to load the graph with each module checked; `embed.js`
 * holds the same table, so the page's one `integrity` on that script pins all.
 *
 * Dynamic imports (the editor, the language server's client, the item views, the
 * upgrader) go through a guard the loader installs: the build rewrites each
 * `import("./x.js")` into `guard("./x.js", import.meta.url)`, then `import()`,
 * so a lazy chunk is checked before it is fetched. Without a loader the guard
 * is absent and the import is as it was.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** What the table says of one module. */
export interface ChunkEntry {
  /** `sha384-<base64>` of the file. */
  hash: string;
  /** Files it imports statically, by name, in the directory. */
  imports: string[];
}

/** A file the page fetches as data or as a style, besides the modules. */
export interface Asset {
  /** Relative to the table's directory. */
  path: string;
  hash: string;
}

/** `chunks.json`. */
export interface ChunkTable {
  chunks: Record<string, ChunkEntry>;
  /** The frame documents by kind (`wasm`, `eval`, `plain`, `render`), for an inline frame. */
  frames?: Record<string, Asset>;
  /** The theme presets' sheets by name. */
  styles?: Record<string, Asset>;
  /** The message catalogues by language tag, each `export default <JSON>;`. */
  locales?: Record<string, Asset>;
}

/** The symbol under which the loader leaves its guard (a global, so every copy of a chunk finds it). */
export const GUARD = "code-playgrounds.guard";

export const sri = (bytes: Uint8Array | string, algorithm: "sha256" | "sha384" = "sha384") =>
  `${algorithm}-${createHash(algorithm).update(bytes).digest("base64")}`;

/** `import("./x.js")`'s specifiers, and those of the other imports, in a built module. */
export function importsOf(source: string): { static: string[]; dynamic: string[] } {
  const dynamic = [...source.matchAll(/import\(\s*["'](\.\/[^"']+)["']\s*\)/g)].map((m) => m[1]);
  const all = [...source.matchAll(/(?:from|import)\s*["'](\.\/[^"']+)["']/g)].map((m) => m[1]);
  const dyn = new Set(dynamic);
  return {
    static: all.filter((s): s is string => s !== undefined && !dyn.has(s)),
    dynamic: dynamic.filter((s): s is string => s !== undefined),
  };
}

/**
 * Rewrites each `import("./x.js")` of the built modules in `dir` to ask the
 * guard first. Returns the files it changed.
 */
export function guardDynamicImports(dir: string): string[] {
  const changed: string[] = [];
  const guard = `globalThis[Symbol.for("${GUARD}")]?.`;
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".js"))) {
    const source = readFileSync(join(dir, name), "utf8");
    if (source.includes(GUARD)) continue;
    const guarded = source.replace(
      /(?<![\w$.])import\(\s*(["'])(\.\/[^"']+)\1\s*\)/g,
      (_all, quote: string, spec: string) =>
        `Promise.resolve(${guard}(${quote}${spec}${quote}, import.meta.url)).then(() => import(${quote}${spec}${quote}))`,
    );
    if (guarded !== source) {
      writeFileSync(join(dir, name), guarded);
      changed.push(name);
    }
  }
  return changed;
}

/** The table of the modules in `dir`, and the file `chunks.json` written from it. */
export function writeChunkTable(dir: string): ChunkTable {
  const chunks: Record<string, ChunkEntry> = {};
  for (const name of readdirSync(dir)
    .filter((n) => n.endsWith(".js"))
    .sort()) {
    const bytes = readFileSync(join(dir, name));
    chunks[name] = {
      hash: sri(bytes),
      imports: importsOf(bytes.toString("utf8")).static.map((s) => s.slice(2)),
    };
  }
  const table: ChunkTable = { chunks };
  writeFileSync(join(dir, "chunks.json"), `${JSON.stringify(table, null, 1)}\n`);
  return table;
}
