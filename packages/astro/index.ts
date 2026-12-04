/**
 * The Astro integration (docs/plan.md §5, D68):
 *
 *   import playgrounds from "<this repo>/packages/astro/index.ts";
 *   export default defineConfig({
 *     integrations: [playgrounds({ dir: process.env.PLAYGROUNDS, base: "/playgrounds/" })],
 *   });
 *
 * - Markdown: ```<language> playground fences become `<code-playground>`.
 *   The plugin joins the Markdown processor's own list: the unified
 *   processor's `remarkPlugins`, Sätteri's `mdastPlugins` (./satteri.ts); only
 *   where the processor has neither does it fall back to `markdown.remarkPlugins`.
 * - Build: copies the playgrounds directory (`packages.playgrounds`) into
 *   the output at `base`, writable, renders its `headers.json` for the site's
 *   own base (`url`) and appends the rules to the output's `_headers` (created
 *   if absent), or for nginx and Caddy writes `headers/<file>` in the copy
 *   (`host`); for `host: "none"` it writes none. It then verifies the result as the host will serve it
 *   (packages/build/verify.ts): a failure fails the build (`verify: "warn"`
 *   only says it). It adds no inline script or style, so a site's CSP-hash
 *   step is unaffected, whichever runs first.
 * - CSP: with `security.csp` on, the hash of Solid's hydration script (which
 *   `@astrojs/solid-js` injects and Astro does not hash) joins `scriptDirective.hashes`.
 * - Islands: a bundled page script (not inline) marks an `astro-island` whose
 *   server-rendered Run is pressed before it hydrates (`data-pg-pressed`);
 *   `<Playground>` runs once it has settled. The mark is on the island, which
 *   a later island's render keeps (D61).
 * - Outputs computed at build time (D41): after the build, each
 *   `<code-playground precompute>` (a fence with `precompute` in its meta,
 *   every fence with `precompute: "all"`, or an element written so) gets its
 *   outputs, run once under Node.js (packages/build/precompute.ts).
 *   `precompute: false` skips the step.
 * - Dev server: serves the directory at `base` with its headers (`astro dev`,
 *   packages/serve).
 * - Astro's own `base` (a site served at /sub/) prefixes the URLs only: the
 *   pages load /sub/playgrounds/…, the copy goes to <output>/playgrounds/. The
 *   directory has no base of its own, so its rules name the full URL.
 * - The site's own pages need `frame-src 'self'` and `connect-src 'self'`
 *   in their CSP: `pageAdditions()` and `mergeCsp()` from packages/headers.
 *
 * Typed structurally, so this repository needs no `astro` package; the
 * hooks' parameters are loose enough that Astro's own contexts fit them
 * (`astro check` over tests/consumer, in `checks.consumer`).
 */
import { createHash } from "node:crypto";
import { appendFile, chmod, cp, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { precomputeSite } from "../build/precompute.ts";
import { verifySite } from "../build/verify.ts";
import { report } from "../conformance/findings.ts";
import {
  type Host,
  type RenderOptions,
  renderFor,
  rulesFor,
  validateHeadersData,
} from "../headers/index.ts";
import { serveDirectory, toNodeHandler } from "../serve/index.ts";
import { remarkPlaygrounds } from "./remark.ts";
import { satteriPlaygrounds } from "./satteri.ts";

export interface Options {
  /** The built playgrounds directory (`packages.playgrounds`). */
  dir: string;
  /** Where the site serves it (default `/playgrounds/`). */
  base?: string;
  /** Render the header rules for the site (default true): `_headers`, or nginx's and Caddy's file. Never for `host: "none"`. */
  headers?: boolean;
  /**
   * The host that serves the site (default `cloudflare`; `netlify` shares its
   * `_headers`). `none` is a host that sends no headers (GitHub Pages): no
   * header file is written, and the build verifies the `<meta>` policies instead.
   */
  host?: Host;
  /** Who may frame the frame documents (default `'self'`). */
  frameAncestors?: string;
  /** `detach` removes `X-Frame-Options` from the frames (default `keep`). */
  xFrameOptions?: "keep" | "detach";
  /** Verify the built site as `host` serves it (default true); `"warn"` reports without failing. */
  verify?: boolean | "warn";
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
    security?: { csp?: unknown };
    markdown?: {
      processor?: {
        name?: string;
        options?: { mdastPlugins?: unknown; remarkPlugins?: unknown };
      };
    };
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

/**
 * The CSP hash of Solid's hydration script, the inline script
 * `@astrojs/solid-js` puts in a page and Astro's CSP does not hash; undefined
 * where `@solidjs/web` is not installed. It changes with `@solidjs/web`.
 */
export async function solidHydrationHash(): Promise<string | undefined> {
  try {
    const web = (await import("@solidjs/web")) as { generateHydrationScript?: () => string };
    const script = /<script[^>]*>([\s\S]*)<\/script>/.exec(web.generateHydrationScript?.() ?? "");
    return script?.[1] === undefined
      ? undefined
      : `sha256-${createHash("sha256").update(script[1]).digest("base64")}`;
  } catch {
    return undefined;
  }
}

export default function playgrounds(options: Options) {
  const base = joinBase(options.base ?? "/playgrounds/");
  let url = base;
  return {
    name: "playgrounds",
    hooks: {
      "astro:config:setup": async ({ config, updateConfig, injectScript }: SetupContext) => {
        url = joinBase(config.base ?? "/", base);
        injectScript?.("page", PRESSED);
        const plugin = { dir: options.dir, base: url, precomputeAll: options.precompute === "all" };
        const processor = config.markdown?.processor;
        const mdast = processor?.options?.mdastPlugins;
        const remark = processor?.options?.remarkPlugins;
        // Each processor's options are its own, for integrations to extend.
        if (processor?.name === "satteri" && Array.isArray(mdast))
          (mdast as unknown[]).push(satteriPlaygrounds(plugin));
        else if (processor?.name === "unified" && Array.isArray(remark))
          (remark as unknown[]).push([remarkPlaygrounds, plugin]);
        else
          updateConfig({
            markdown: { remarkPlugins: [[remarkPlaygrounds, plugin]] },
          } as never);
        if (config.security?.csp) {
          const hash = await solidHydrationHash();
          if (hash)
            updateConfig({ security: { csp: { scriptDirective: { hashes: [hash] } } } } as never);
        }
      },
      "astro:server:setup": ({ server }: ServerContext) => {
        const handle = toNodeHandler(serveDirectory(options.dir, { base: url }));
        (server.middlewares.use as (handler: Handler) => unknown)(handle);
      },
      "astro:build:done": async ({ dir, logger }: BuildDoneContext) => {
        const site = fileURLToPath(dir);
        if (options.precompute !== false) {
          const done = await precomputeSite(site, {
            playgrounds: options.dir,
            ...(logger ? { warn: (m: string) => logger.warn(m) } : {}),
          });
          if (done.playgrounds > 0)
            logger?.info(`precomputed ${done.playgrounds} playgrounds on ${done.pages} pages`);
        }
        const host = options.host ?? "cloudflare";
        const render: RenderOptions = {
          base: url,
          ...(options.frameAncestors === undefined
            ? {}
            : { frameAncestors: options.frameAncestors }),
          ...(options.xFrameOptions === undefined ? {} : { xFrameOptions: options.xFrameOptions }),
        };
        await copyInto(options.dir, site, base, options.headers ?? true, { ...render, host });
        if (options.verify === false) return;
        const findings = await verifySite(site, { ...render, host, directory: base });
        const failed = findings.filter((f) => !f.ok);
        if (failed.length === 0) logger?.info(`verified for ${host}: ${findings.length} checks`);
        else if (options.verify === "warn") logger?.warn(report(failed));
        else
          throw new Error(
            `the site does not serve the playgrounds as ${host === "none" ? "a host with no headers" : host} would:\n${report(failed)}`,
          );
      },
    },
  };
}

/**
 * Copies the playgrounds into a built site at `base`, and renders their
 * headers for the site: `render.base` is the URL base (Astro's own base
 * included), by default `base`.
 */
export async function copyInto(
  from: string,
  site: string,
  base: string,
  headers: boolean,
  render: Partial<RenderOptions> & { host?: Host } = {},
): Promise<void> {
  const target = join(site, base);
  await cp(from, target, { recursive: true, dereference: true });
  // The store's files are read-only; a later build must be able to empty the output.
  await chmod(target, 0o755);
  for (const entry of await readdir(target, { recursive: true, withFileTypes: true }))
    await chmod(join(entry.parentPath, entry.name), entry.isDirectory() ? 0o755 : 0o644);
  const { host = "cloudflare", ...options } = render;
  if (!headers || host === "none") return;
  const data = validateHeadersData(JSON.parse(await readFile(join(from, "headers.json"), "utf8")));
  const text = renderFor(host, rulesFor(data, { ...options, base: options.base ?? base }));
  if (host === "nginx" || host === "caddy") {
    await mkdir(join(target, "headers"), { recursive: true });
    await writeFile(join(target, "headers", host === "nginx" ? "nginx.conf" : "Caddyfile"), text);
    return;
  }
  const file = join(site, "_headers");
  const exists = await stat(file).catch(() => undefined);
  const separator = exists
    ? "\n# Playgrounds (packages/headers)\n"
    : "# Playgrounds (packages/headers)\n";
  await appendFile(file, separator + text);
}

export { remarkPlaygrounds } from "./remark.ts";
export { satteriPlaygrounds } from "./satteri.ts";
