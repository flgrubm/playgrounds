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
 *   the output at `base`, and appends its header rules to the output's
 *   `_headers` (created if absent). It adds no inline script or style, so a
 *   site's CSP-hash step is unaffected, whichever runs first.
 * - The site's own pages need `frame-src 'self'` and `connect-src 'self'`
 *   in their CSP: `pageAdditions()` and `mergeCsp()` from packages/headers.
 *
 * Typed structurally, so this repository needs no `astro` package.
 */
import { appendFile, cp, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { remarkPlaygrounds } from "./remark.ts";
import { satteriPlaygrounds } from "./satteri.ts";

export interface Options {
  /** The built playgrounds directory (`packages.playgrounds`). */
  dir: string;
  /** Where the site serves it (default `/playgrounds/`). */
  base?: string;
  /** Append the header rules to the output's `_headers` (default true). */
  headers?: boolean;
}

interface SetupContext {
  config: { markdown?: { processor?: { name?: string; options?: { mdastPlugins?: unknown[] } } } };
  updateConfig(config: { markdown: { remarkPlugins: unknown[] } }): void;
}
interface BuildDoneContext {
  dir: URL;
}

export default function playgrounds(options: Options) {
  const base = options.base ?? "/playgrounds/";
  return {
    name: "playgrounds",
    hooks: {
      "astro:config:setup": ({ config, updateConfig }: SetupContext) => {
        const processor = config.markdown?.processor;
        // Sätteri's options are the processor's own, for integrations to extend.
        if (processor?.name === "satteri" && processor.options?.mdastPlugins)
          processor.options.mdastPlugins.push(satteriPlaygrounds({ dir: options.dir, base }));
        else
          updateConfig({
            markdown: { remarkPlugins: [[remarkPlaygrounds, { dir: options.dir, base }]] },
          });
      },
      "astro:build:done": async ({ dir }: BuildDoneContext) => {
        await copyInto(options.dir, fileURLToPath(dir), base, options.headers ?? true);
      },
    },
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
