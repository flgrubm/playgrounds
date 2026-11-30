/**
 * A remark plugin: a fenced code block whose meta says `playground` becomes
 * a `<code-playground>` for its language (docs/plan.md §5):
 *
 *   ```ocaml playground
 *   let x = 1
 *   ```
 *
 * The block's code goes inside the element, highlighted at build time by
 * the package's own grammar (classes, no inline styles), so the page reads
 * well before the element's script runs, and without it. The first one on a
 * page also emits the element's script. A block for a language the
 * playgrounds do not have is left as it is.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { escapeHtml, type Grammar, Highlighter } from "../core/highlight.ts";

interface Node {
  type: string;
  lang?: string | null;
  meta?: string | null;
  value?: string;
  children?: Node[];
}

export interface RemarkOptions {
  /** The built playgrounds directory (`packages.playgrounds`). */
  dir: string;
  /** Where the site serves it: `/playgrounds/`. */
  base: string;
}

interface Entry {
  id: string;
  aliases: string[];
  path: string;
}

/** The languages a playgrounds directory has, with a highlighter each, loaded once. */
function load(dir: string) {
  const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as { packages: Entry[] };
  const languages = new Map<string, { id: string; highlighter: Highlighter; grammar: string }>();
  for (const entry of index.packages) {
    const manifest = JSON.parse(readFileSync(join(dir, entry.path, "manifest.json"), "utf8")) as {
      grammar: { path: string };
    };
    const grammar = JSON.parse(
      readFileSync(join(dir, entry.path, manifest.grammar.path), "utf8"),
    ) as Grammar;
    const language = {
      id: entry.id,
      highlighter: new Highlighter([grammar]),
      grammar: grammar.name,
    };
    for (const name of [entry.id, ...entry.aliases]) languages.set(name, language);
  }
  return languages;
}

const attribute = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

export function remarkPlaygrounds(options: RemarkOptions) {
  const languages = load(options.dir);
  const base = options.base.endsWith("/") ? options.base : `${options.base}/`;
  return (tree: Node): void => {
    let first = true;
    const visit = (node: Node) => {
      node.children?.forEach((child, i) => {
        const words = (child.meta ?? "").split(/\s+/);
        const language = child.lang ? languages.get(child.lang) : undefined;
        if (child.type === "code" && words.includes("playground") && language && node.children) {
          const code = child.value ?? "";
          const label = /^label="([^"]*)"$/.exec(
            words.find((w) => w.startsWith("label=")) ?? "",
          )?.[1];
          const script = first
            ? `<script type="module" src="${attribute(`${base}element/code-playground.js`)}"></script>\n`
            : "";
          first = false;
          node.children[i] = {
            type: "html",
            value:
              `${script}<code-playground language="${attribute(language.id)}" base="${attribute(base)}"` +
              `${label ? ` label="${attribute(label)}"` : ""}` +
              `${words.includes("readonly") ? " readonly" : ""}>` +
              `<pre class="pg-static"><code>${language.highlighter.toHtml(language.grammar, code) || escapeHtml(code)}</code></pre>` +
              "</code-playground>",
          };
        } else visit(child);
      });
    };
    visit(tree);
  };
}
