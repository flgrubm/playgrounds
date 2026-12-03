/**
 * A remark plugin, for Astro's unified Markdown processor (Sätteri's is
 * ./satteri.ts): a fenced code block whose meta says `playground` becomes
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
 * playgrounds do not have is left as it is. `precompute` in the meta (or the
 * integration's `precompute: "all"`) marks the element for outputs computed
 * at build time (D41). A fence marked `prelude`, `setup` or `tests` instead of
 * `playground` is removed and given to the next playground of its language,
 * as a child template (D49).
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
  /** Mark every playground for outputs computed at build time, not only `precompute` blocks. */
  precomputeAll?: boolean;
}

interface Entry {
  id: string;
  aliases: string[];
  path: string;
}

export type Languages = Map<string, { id: string; highlighter: Highlighter; grammar: string }>;

/**
 * The languages a playgrounds directory has, loaded once, with one highlighter
 * for all their grammars (Shiki warns of more than ten instances).
 */
export function load(dir: string): Languages {
  const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as { packages: Entry[] };
  const entries = index.packages.map((entry) => {
    const manifest = JSON.parse(readFileSync(join(dir, entry.path, "manifest.json"), "utf8")) as {
      grammar: { path: string };
    };
    const grammar = JSON.parse(
      readFileSync(join(dir, entry.path, manifest.grammar.path), "utf8"),
    ) as Grammar;
    return { entry, grammar };
  });
  const highlighter = new Highlighter(entries.map((e) => e.grammar));
  const languages: Languages = new Map();
  for (const { entry, grammar } of entries) {
    const language = { id: entry.id, highlighter, grammar: grammar.name };
    for (const name of [entry.id, ...entry.aliases]) languages.set(name, language);
  }
  return languages;
}

const attribute = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

/**
 * The HTML for a fenced block, or undefined if it is no playground: its meta
 * has no `playground`, or the playgrounds lack its language. `script` adds
 * the element's script, for the first playground of a page.
 */
/** Code a fence gives the next playground of its language: `prelude`, `setup` or `tests` (D49). */
export type Parts = Partial<Record<(typeof PART_ROLES)[number], string>>;
const PART_ROLES = ["prelude", "setup", "tests"] as const;

/**
 * The part a fence holds, if it is one: ` ```ocaml prelude ` (or `setup`,
 * `tests`) without `playground`, for a language the playgrounds have. It
 * attaches to the next playground fence of that language on the page.
 */
export function partOf(
  languages: Languages,
  block: { lang?: string | null | undefined; meta?: string | null | undefined; value?: string },
): { language: string; role: keyof Parts; text: string } | undefined {
  const words = (block.meta ?? "").split(/\s+/);
  const language = block.lang ? languages.get(block.lang) : undefined;
  const role = PART_ROLES.find((r) => words.includes(r));
  if (!language || !role || words.includes("playground")) return undefined;
  return { language: language.id, role, text: block.value ?? "" };
}

/** Collects part fences and hands them to the next playground of their language. */
export class PartsByLanguage {
  readonly #pending = new Map<string, Parts>();
  add(part: { language: string; role: keyof Parts; text: string }): void {
    this.#pending.set(part.language, {
      ...this.#pending.get(part.language),
      [part.role]: part.text,
    });
  }
  take(languages: Languages, lang: string | null | undefined): Parts | undefined {
    const id = lang ? languages.get(lang)?.id : undefined;
    if (!id) return undefined;
    const parts = this.#pending.get(id);
    this.#pending.delete(id);
    return parts;
  }
}

export function playgroundHtml(
  languages: Languages,
  base: string,
  block: { lang?: string | null | undefined; meta?: string | null | undefined; value?: string },
  script: boolean,
  precomputeAll = false,
  parts: Parts = {},
): string | undefined {
  // `label="…"` may hold spaces and the words `playground` or `readonly`: take it out first.
  const meta = block.meta ?? "";
  const label = /(?:^|\s)label="([^"]*)"/.exec(meta)?.[1];
  const words = meta.replace(/(?:^|\s)label="[^"]*"/, " ").split(/\s+/);
  const language = block.lang ? languages.get(block.lang) : undefined;
  if (!words.includes("playground") || !language) return undefined;
  const code = block.value ?? "";
  return (
    (script
      ? `<script type="module" src="${attribute(`${base}element/code-playground.js`)}"></script>\n`
      : "") +
    `<code-playground language="${attribute(language.id)}" base="${attribute(base)}"` +
    `${label ? ` label="${attribute(label)}"` : ""}` +
    `${words.includes("readonly") ? " readonly" : ""}` +
    `${precomputeAll || words.includes("precompute") ? " precompute" : ""}>` +
    `<pre class="pg-static"><code>${language.highlighter.toHtml(language.grammar, code) || escapeHtml(code)}</code></pre>` +
    PART_ROLES.map((role) =>
      parts[role] === undefined
        ? ""
        : `<template data-${role}>${escapeHtml(parts[role])}</template>`,
    ).join("") +
    "</code-playground>"
  );
}

/** `base` with its trailing slash. */
export const normaliseBase = (base: string) => (base.endsWith("/") ? base : `${base}/`);

export function remarkPlaygrounds(options: RemarkOptions) {
  const languages = load(options.dir);
  const base = normaliseBase(options.base);
  return (tree: Node): void => {
    let first = true;
    const parts = new PartsByLanguage();
    const visit = (node: Node) => {
      node.children?.forEach((child, i) => {
        const part = child.type === "code" ? partOf(languages, child) : undefined;
        if (part && node.children) {
          parts.add(part);
          node.children[i] = { type: "html", value: "" };
          return;
        }
        const html =
          child.type === "code"
            ? playgroundHtml(
                languages,
                base,
                child,
                first,
                options.precomputeAll,
                parts.take(languages, child.lang),
              )
            : undefined;
        if (html !== undefined && node.children) {
          first = false;
          node.children[i] = { type: "html", value: html };
        } else visit(child);
      });
    };
    visit(tree);
  };
}
