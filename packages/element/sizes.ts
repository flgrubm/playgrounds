/**
 * What a page downloads for the elements (docs/plan.md D69): the brotli size
 * of every file in a built `element/` directory, and, for each entry, of the
 * files it loads with it (static imports) and of each chunk it loads later
 * (dynamic imports), by first use.
 *
 *   node packages/element/sizes.ts <dir>            print the table
 *   node packages/element/sizes.ts <dir> --check    fail when a budget is exceeded
 *
 * The budgets are `size-budget.json`: bytes (brotli) a page may download for
 * `define` (the shells), and for each group a page loads on first use. They
 * are ceilings with room to grow a little, not records: raise one with a
 * reason in the commit.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";

const brotli = (file: string): number =>
  brotliCompressSync(readFileSync(file), {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: 0 },
  }).length;

/** Specifiers of `import … from "./x.js"` and `import("./x.js")` in a file, static and dynamic apart. */
function importsOf(source: string): { static: string[]; dynamic: string[] } {
  const dynamic = [...source.matchAll(/import\(\s*["'](\.\/[^"']+)["']\s*\)/g)].map((m) => m[1]);
  const all = [...source.matchAll(/(?:from|import)\s*["'](\.\/[^"']+)["']/g)].map((m) => m[1]);
  const dyn = new Set(dynamic);
  return {
    static: all.filter((s): s is string => s !== undefined && !dyn.has(s)),
    dynamic: dynamic.filter((s): s is string => s !== undefined),
  };
}

export interface Report {
  files: Record<string, number>;
  /** An entry's own and statically imported files, summed. */
  entries: Record<string, number>;
  /** Each chunk a dynamic import loads, with what it pulls in statically beyond the page's earlier loads. */
  lazy: Record<string, number>;
}

export function measure(dir: string, entries = ["define.js", "index.js"]): Report {
  const files: Record<string, number> = {};
  const source: Record<string, string> = {};
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".js"))) {
    files[name] = brotli(join(dir, name));
    source[name] = readFileSync(join(dir, name), "utf8");
  }
  // The sheets a page links: only their sizes.
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".css")))
    files[name] = brotli(join(dir, name));
  const closure = (start: string, seen = new Set<string>()): Set<string> => {
    if (seen.has(start) || !source[start]) return seen;
    seen.add(start);
    for (const next of importsOf(source[start] as string).static)
      closure(next.replace("./", ""), seen);
    return seen;
  };
  const sum = (names: Iterable<string>) =>
    [...names].reduce((total, name) => total + (files[name] ?? 0), 0);
  const report: Report = { files, entries: {}, lazy: {} };
  for (const entry of entries) report.entries[entry] = sum(closure(entry));
  // The chunks an entry or a chunk loads later, each with what it needs that is not already loaded.
  const loaded = new Set(entries.flatMap((e) => [...closure(e)]));
  const queue = [...loaded];
  while (queue.length > 0) {
    const name = queue.shift() as string;
    for (const next of importsOf(source[name] ?? "").dynamic) {
      const chunk = next.replace("./", "");
      if (report.lazy[chunk] !== undefined || !source[chunk]) continue;
      const group = closure(chunk);
      report.lazy[chunk] = sum([...group].filter((f) => !loaded.has(f)));
      queue.push(...group);
    }
  }
  return report;
}

if (import.meta.main) {
  const [dir, flag] = process.argv.slice(2);
  if (!dir) {
    console.error("usage: sizes.ts <dir> [--check]");
    process.exit(2);
  }
  const report = measure(dir);
  const kB = (n: number) => `${(n / 1000).toFixed(1)} kB`;
  for (const [name, size] of Object.entries(report.entries)) console.log(`${name}: ${kB(size)}`);
  for (const [name, size] of Object.entries(report.lazy).sort((a, b) => b[1] - a[1]))
    console.log(`  later ${name}: ${kB(size)}`);
  if (flag === "--check") {
    const budget = JSON.parse(
      readFileSync(join(import.meta.dirname, "size-budget.json"), "utf8"),
    ) as { define: number; index: number; "static.css": number; chunks: Record<string, number> };
    const failures: string[] = [];
    const over = (what: string, size: number, max: number | undefined) => {
      if (max !== undefined && size > max) failures.push(`${what}: ${size} B > ${max} B`);
    };
    over("define.js", report.entries["define.js"] ?? 0, budget.define);
    over("index.js", report.entries["index.js"] ?? 0, budget.index);
    over("static.css", report.files["static.css"] ?? 0, budget["static.css"]);
    for (const [name, size] of Object.entries(report.lazy)) {
      const key = name.replace(/-[A-Za-z0-9_-]{8}\.js$/, "");
      over(name, size, budget.chunks[key]);
    }
    if (failures.length > 0) {
      console.error(failures.join("\n"));
      process.exit(1);
    }
  }
}
