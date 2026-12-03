/**
 * The same transform as ./remark.ts, as a plugin for Sätteri, Astro's
 * default Markdown processor from Astro 7, which runs no remark plugins.
 * The integration adds it to the site's processor (./index.ts).
 *
 * Shaped as `satteri`'s `defineMdastPlugin` takes it, typed structurally so
 * this package needs no `satteri`: a factory, called once per document, that
 * returns a visitor for `code` blocks.
 */
import {
  load,
  normaliseBase,
  PartsByLanguage,
  partOf,
  playgroundHtml,
  type RemarkOptions,
} from "./remark.ts";

interface Code {
  lang?: string | null;
  meta?: string | null;
  value: string;
}
interface Context {
  replaceNode(node: Code, replacement: { type: "html"; value: string }): void;
}

export function satteriPlaygrounds(options: RemarkOptions) {
  const languages = load(options.dir);
  const base = normaliseBase(options.base);
  return () => {
    let first = true;
    const parts = new PartsByLanguage();
    return {
      name: "playgrounds",
      code(node: Code, ctx: Context) {
        const part = partOf(languages, node);
        if (part) {
          parts.add(part);
          ctx.replaceNode(node, { type: "html", value: "" });
          return;
        }
        const html = playgroundHtml(
          languages,
          base,
          node,
          first,
          options.precomputeAll,
          parts.take(languages, node.lang),
        );
        if (html === undefined) return;
        first = false;
        ctx.replaceNode(node, { type: "html", value: html });
      },
    };
  };
}
