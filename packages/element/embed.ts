/**
 * The one script a page adds to use playgrounds with no build (docs/plan.md D88):
 *
 *   <script type="module" crossorigin="anonymous" integrity="sha384-…"
 *     src="https://cdn.jsdelivr.net/npm/code-playgrounds@1.0.0/cdn/embed.js"
 *     data-sources="https://cdn.jsdelivr.net/npm/@scope/language@1.0.0/cdn/ sha256-…"
 *     data-upgrade="pre > code[class*='language-']"></script>
 *
 * The page's `integrity` checks this file. It holds the SHA-384 of every module
 * of the elements, of the frame documents, the theme sheets and the message
 * catalogues of its release (`chunks.ts`' table, written in by the build), so one
 * hash pins all of them: the loader (`loader.ts`) loads each module as a script
 * with its `integrity`, leaves first, and an inline frame's document is fetched
 * with `integrity` too. `data-sources` pins the index of the language packages the
 * same way. No language is named here: a language's own embed supplies the table
 * of its languages.
 *
 * It reads its own `data-*`:
 *
 * - `sources`: directories of built language packages (each has an `index.json`), each
 *   optionally followed by the Subresource Integrity value of that `index.json`; several
 *   are merged, and a language two have is the first one's;
 * - `upgrade`: a selector; matching `<pre><code class="language-x">` blocks become
 *   playgrounds (`upgrade()`, docs/plan.md D80);
 * - `frames`: `inline`, `auto` (the default) or the URL of a directory of frame
 *   documents (`configure({ frames })`);
 * - `lang`: language tags (space-separated) whose message catalogue to load;
 * - `theme`: a theme preset's name, linked as a stylesheet with its hash.
 */
import type { ChunkTable } from "./chunks.ts";
import { defineWith } from "./loader.ts";

/** Written in by the build (`embed-build.ts`). */
declare const __PG_TABLE__: ChunkTable;

const here = import.meta.url;
const tag = [...document.querySelectorAll<HTMLScriptElement>("script[type=module]")].find(
  (s) => s.src === here,
);
const data = (name: string): string | null => tag?.getAttribute(`data-${name}`) ?? null;

const loaded = await defineWith(new URL("element/", here), __PG_TABLE__);

// `data-sources`: `<url> [<SRI>]`, repeated: a directory of packages and the hash of its
// `index.json`; the first is the page's base, a name two have is the first one's.
const sources: { base: string; integrity?: string }[] = [];
for (const token of (data("sources") ?? "").trim().split(/\s+/).filter(Boolean)) {
  const last = sources[sources.length - 1];
  if (/^sha(256|384|512)-/.test(token) && last && last.integrity === undefined)
    last.integrity = token;
  else sources.push({ base: new URL(token, document.baseURI).href });
}
loaded.configure({
  ...(sources[0] ? { base: sources[0].base, sources } : {}),
  ...(data("frames")?.trim() ? { frames: data("frames")?.trim() as string } : {}),
});
for (const language of (data("lang") ?? "").split(/\s+/).filter(Boolean))
  await loaded.language(language);
const theme = data("theme")?.trim();
if (theme) await loaded.theme(theme);

const selector = data("upgrade");
if (selector !== null) {
  // The upgrader is part of `index.js`; its chunk is checked like the others.
  const index = await loaded.entry<{ upgrade(selector?: string): Promise<unknown> }>("index.js");
  await index.upgrade(selector.trim() || undefined);
}
