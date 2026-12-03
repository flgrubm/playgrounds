/**
 * The Astro integration (docs/plan.md §5):
 *
 *   import playgrounds from "<this repo>/packages/astro/index.ts";
 *   export default defineConfig({
 *     integrations: [playgrounds({ dir: process.env.PLAYGROUNDS, base: "/playgrounds/" })],
 *   });
 *
 * - Markdown: ```<language> playground fences become `<code-playground>`,
 *   with Sätteri, Astro 7's default Markdown processor (./satteri.ts), or the
 *   unified one (./remark.ts), whichever the site uses.
 * - Build: copies the playgrounds directory (`packages.playgrounds`) into
 *   the output at `base`, writable, and appends its header rules to the
 *   output's `_headers` (created if absent). It adds no inline script or
 *   style, so a site's CSP-hash step is unaffected, whichever runs first.
 * - Islands: a bundled page script (not inline) marks an `astro-island` whose
 *   server-rendered Run is pressed before it hydrates (`data-pg-pressed`);
 *   `<Playground>` runs once it has settled. The mark is on the island, which
 *   a later island's render keeps (D61).
 * - Outputs computed at build time (D41): after the build, each
 *   `<code-playground precompute>` (a fence with `precompute` in its meta,
 *   every fence with `precompute: "all"`, or an element written so) gets its
 *   outputs, run once under Node.js (packages/build/precompute.ts).
 *   `precompute: false` skips the step.
 * - Dev server: serves the directory at `base` (`astro dev`).
 * - Astro's own `base` (a site served at /sub/) prefixes the URLs only: the
 *   pages load /sub/playgrounds/…, the copy goes to <output>/playgrounds/.
 *   Build the playgrounds directory with that full URL base, so that its
 *   header rules name it.
 * - The site's own pages need `frame-src 'self'` and `connect-src 'self'`
 *   in their CSP: `pageAdditions()` and `mergeCsp()` from packages/headers.
 *
 * Typed structurally, so this repository needs no `astro` package; the
 * hooks' parameters are loose enough that Astro's own contexts fit them
 * (`astro check` over tests/consumer, in `checks.consumer`).
 */
import { appendFile, chmod, cp, readdir, readFile, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { precomputeSite } from "../build/precompute.ts";
import { remarkPlaygrounds } from "./remark.ts";
import { satteriPlaygrounds } from "./satteri.ts";

export interface Options {
  /** The built playgrounds directory (`packages.playgrounds`). */
  dir: string;
  /** Where the site serves it (default `/playgrounds/`). */
  base?: string;
  /** Append the header rules to the output's `_headers` (default true). */
  headers?: boolean;
  /**
   * Outputs computed at build time: for marked playgrounds (`true`, the
   * default), for every fence (`"all"`), or not at all (`false`).
   */
  precompute?: boolean | "all";
}

interface SetupContext {
  injectScript?(stage: "page", content: string): void;
  config: {
    base?: string;
    markdown?: { processor?: { name?: string; options?: { mdastPlugins?: unknown } } };
  };
  updateConfig(config: never): unknown;
}
interface ServerContext {
  server: { middlewares: { use(...handler: never[]): unknown } };
}
interface BuildDoneContext {
  dir: URL;
  logger?: { info(message: string): void; warn(message: string): void };
}
type Handler = (request: IncomingMessage, response: ServerResponse, next: () => void) => void;

/**
 * Keeps a Run pressed before an island hydrates on the island itself (D61):
 * `<Playground>` reads it once it has settled.
 */
export const PRESSED = `document.addEventListener("click", (event) => {
  const run = event.target instanceof Element ? event.target.closest(".pg-run") : null;
  const island = run ? run.closest("astro-island") : null;
  if (island && island.hasAttribute("ssr")) island.setAttribute("data-pg-pressed", "");
}, true);`;

/** `/a/` and `/b/` as `/a/b/`, with one slash at each end. */
export function joinBase(...parts: string[]): string {
  const inner = parts.map((p) => p.replace(/^\/+|\/+$/g, "")).filter(Boolean);
  return inner.length ? `/${inner.join("/")}/` : "/";
}

export default function playgrounds(options: Options) {
  const base = joinBase(options.base ?? "/playgrounds/");
  let url = base;
  return {
    name: "playgrounds",
    hooks: {
      "astro:config:setup": ({ config, updateConfig, injectScript }: SetupContext) => {
        url = joinBase(config.base ?? "/", base);
        injectScript?.("page", PRESSED);
        const plugin = { dir: options.dir, base: url, precomputeAll: options.precompute === "all" };
        const processor = config.markdown?.processor;
        const mdast = processor?.options?.mdastPlugins;
        // Sätteri's options are the processor's own, for integrations to extend.
        if (processor?.name === "satteri" && Array.isArray(mdast))
          (mdast as unknown[]).push(satteriPlaygrounds(plugin));
        else
          updateConfig({
            markdown: { remarkPlugins: [[remarkPlaygrounds, plugin]] },
          } as never);
      },
      "astro:server:setup": ({ server }: ServerContext) => {
        (server.middlewares.use as (handler: Handler) => unknown)(serve(options.dir, url));
      },
      "astro:build:done": async ({ dir, logger }: BuildDoneContext) => {
        if (options.precompute !== false) {
          const done = await precomputeSite(fileURLToPath(dir), {
            playgrounds: options.dir,
            ...(logger ? { warn: (m: string) => logger.warn(m) } : {}),
          });
          if (done.playgrounds > 0)
            logger?.info(`precomputed ${done.playgrounds} playgrounds on ${done.pages} pages`);
        }
        await copyInto(options.dir, fileURLToPath(dir), base, options.headers ?? true);
      },
    },
  };
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".css": "text/css",
  ".svg": "image/svg+xml",
};

/** The dev server's handler: the playgrounds directory's files under `url`. */
export function serve(dir: string, url: string): Handler {
  return (request, response, next) => {
    let path: string;
    try {
      path = decodeURIComponent((request.url ?? "/").split("?")[0] ?? "/");
    } catch {
      return next();
    }
    if (!path.startsWith(url)) return next();
    const file = join(dir, normalize(path.slice(url.length)).replace(/^(\.\.[/\\])+/, ""));
    readFile(file).then(
      (body) => {
        response.setHeader("Content-Type", TYPES[extname(file)] ?? "application/octet-stream");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.end(body);
      },
      () => next(),
    );
  };
}

/** Copies the playgrounds into a built site at `base`, and appends their headers. */
export async function copyInto(
  from: string,
  site: string,
  base: string,
  headers: boolean,
): Promise<void> {
  const target = join(site, base);
  await cp(from, target, { recursive: true, dereference: true });
  // The store's files are read-only; a later build must be able to empty the output.
  await chmod(target, 0o755);
  for (const entry of await readdir(target, { recursive: true, withFileTypes: true }))
    await chmod(join(entry.parentPath, entry.name), entry.isDirectory() ? 0o755 : 0o644);
  if (!headers) return;
  const rules = await readFile(join(from, "headers", "_headers"), "utf8");
  const file = join(site, "_headers");
  const exists = await stat(file).catch(() => undefined);
  const separator = exists
    ? "\n# Playgrounds (packages/headers)\n"
    : "# Playgrounds (packages/headers)\n";
  await appendFile(file, separator + rules);
}

export { remarkPlaygrounds } from "./remark.ts";
export { satteriPlaygrounds } from "./satteri.ts";
