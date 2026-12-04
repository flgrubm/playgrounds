/**
 * The design tokens (docs/plan.md D11, D69): one list, from which the defaults
 * in `packages/solid/playground.css`, the editor's fallbacks and the table in
 * `docs/styling.md` are generated (`node packages/core/tokens.ts --write`; a
 * test holds the files equal to it).
 *
 * A page sets `--pg-<name>` on `.pg` or an ancestor. The defaults are
 * `--pgd-<name>`: `light-dark(light, dark)` for a colour, so they follow the
 * element's `color-scheme`, which a page sets (`color-scheme: light dark`
 * follows the reader's system). A derived colour reads its hue, so setting
 * `--pg-red` recolours the error, keywords and more at once.
 */

export interface Token {
  name: string;
  /** Light value; with no `dark`, the value in both schemes. */
  light: string;
  dark?: string;
  /** A hue this token is by default: its default is then that hue's. */
  hue?: string;
  doc: string;
}

/** The hues every other colour is derived from. */
export const HUES: Token[] = [
  { name: "red", light: "#cf222e", dark: "#ff7b72", doc: "Red: errors, keywords, deletions." },
  { name: "orange", light: "#953800", dark: "#ffa657", doc: "Orange: parameters, changes." },
  { name: "yellow", light: "#9a6700", dark: "#d29922", doc: "Yellow: warnings." },
  { name: "green", light: "#1a7f37", dark: "#3fb950", doc: "Green: success, insertions." },
  { name: "cyan", light: "#1b7c83", dark: "#39c5cf", doc: "Cyan." },
  { name: "blue", light: "#0969da", dark: "#4493f8", doc: "Blue: accent, links, constants." },
  { name: "purple", light: "#8250df", dark: "#d2a8ff", doc: "Purple: functions." },
];

const ANSI_LIGHT = [
  "#24292f",
  "#cf222e",
  "#116329",
  "#4d2d00",
  "#0969da",
  "#8250df",
  "#1b7c83",
  "#6e7781",
  "#57606a",
  "#a40e26",
  "#1a7f37",
  "#633c01",
  "#218bff",
  "#a475f9",
  "#3192aa",
  "#8c959f",
];
const ANSI_DARK = [
  "#484f58",
  "#ff7b72",
  "#3fb950",
  "#d29922",
  "#58a6ff",
  "#bc8cff",
  "#39c5cf",
  "#b1bac4",
  "#6e7681",
  "#ffa198",
  "#56d364",
  "#e3b341",
  "#79c0ff",
  "#d2a8ff",
  "#56d4dd",
  "#ffffff",
];
/** The ANSI colours that are a hue's own. */
const ANSI_HUE: Record<number, string> = {
  1: "red",
  2: "green",
  3: "yellow",
  4: "blue",
  5: "purple",
  6: "cyan",
};

export const TOKENS: Token[] = [
  { name: "bg", light: "#ffffff", dark: "#0d1117", doc: "Background." },
  { name: "fg", light: "#1f2328", dark: "#e6edf3", doc: "Text." },
  { name: "muted", light: "#6e7781", dark: "#8d96a0", doc: "Secondary text." },
  { name: "border", light: "#d0d7de", dark: "#30363d", doc: "Borders." },
  { name: "code-bg", light: "#f6f8fa", dark: "#161b22", doc: "Code and output background." },
  { name: "accent", light: "#0969da", dark: "#4493f8", hue: "blue", doc: "Run button, focus." },
  { name: "accent-fg", light: "#ffffff", dark: "#0d1117", doc: "Text on the accent." },
  { name: "error", light: "#cf222e", dark: "#f85149", hue: "red", doc: "Errors." },
  { name: "warning", light: "#9a6700", dark: "#d29922", hue: "yellow", doc: "Warnings." },
  { name: "ok", light: "#1a7f37", dark: "#3fb950", hue: "green", doc: "Success." },
  { name: "info", light: "#0969da", dark: "#4493f8", hue: "blue", doc: "Information." },
  { name: "radius", light: "6px", doc: "Corner radius." },
  { name: "gap", light: "0.5rem", doc: "Spacing." },
  { name: "font", light: "system-ui, sans-serif", doc: "Interface font." },
  {
    name: "font-mono",
    light: 'ui-monospace, "SFMono-Regular", Menlo, monospace',
    doc: "Code font.",
  },
  {
    name: "active-line",
    light: "rgba(127, 127, 127, 0.08)",
    dark: "rgba(255, 255, 255, 0.06)",
    doc: "The editor's current line.",
  },
  {
    name: "linked",
    light: "rgba(212, 167, 44, 0.35)",
    dark: "rgba(187, 128, 9, 0.45)",
    doc: "Code linked to a hovered item.",
  },
  {
    name: "marked",
    light: "rgba(9, 105, 218, 0.18)",
    dark: "rgba(68, 147, 248, 0.25)",
    doc: "Code marked by `mark()`.",
  },
  { name: "token-keyword", light: "#cf222e", dark: "#ff7b72", hue: "red", doc: "Keywords." },
  { name: "token-string", light: "#0a3069", dark: "#a5d6ff", doc: "Strings." },
  {
    name: "token-string-expression",
    light: "#0a3069",
    dark: "#a5d6ff",
    doc: "Expressions inside strings.",
  },
  { name: "token-comment", light: "#6e7781", dark: "#8b949e", doc: "Comments." },
  { name: "token-constant", light: "#0550ae", dark: "#79c0ff", hue: "blue", doc: "Constants." },
  {
    name: "token-parameter",
    light: "#953800",
    dark: "#ffa657",
    hue: "orange",
    doc: "Parameters.",
  },
  { name: "token-function", light: "#8250df", dark: "#d2a8ff", hue: "purple", doc: "Functions." },
  { name: "token-punctuation", light: "inherit", doc: "Punctuation: the text colour." },
  { name: "token-link", light: "#0969da", dark: "#58a6ff", hue: "blue", doc: "Links." },
  { name: "token-inserted", light: "#116329", dark: "#7ee787", hue: "green", doc: "Insertions." },
  { name: "token-deleted", light: "#82071e", dark: "#ffa198", hue: "red", doc: "Deletions." },
  { name: "token-changed", light: "#953800", dark: "#ffa657", hue: "orange", doc: "Changes." },
  ...ANSI_LIGHT.map(
    (light, i): Token => ({
      name: `ansi-${i}`,
      light,
      ...(ANSI_DARK[i] ? { dark: ANSI_DARK[i] } : {}),
      ...(ANSI_HUE[i] ? { hue: ANSI_HUE[i] } : {}),
      doc: `ANSI colour ${i}.`,
    }),
  ),
];

const ALL = [...HUES, ...TOKENS];

const plainOf = (t: Token): string =>
  t.dark === undefined ? t.light : `light-dark(${t.light}, ${t.dark})`;

/** The value of `--pgd-<name>`. */
export function defaultOf(t: Token): string {
  return t.hue ? `var(--pg-${t.hue}, var(--pgd-${t.hue}))` : plainOf(t);
}

/** The declarations of every default, for `.pg` and `.pg-code`. */
export function defaultsCss(indent = "  "): string {
  return ALL.map((t) => `${indent}--pgd-${t.name}: ${defaultOf(t)};`).join("\n");
}

/** A fallback chain for an editor outside a `.pg`: the page's, the default, the plain value. */
export function fallback(name: string): string {
  const t = ALL.find((x) => x.name === name);
  return `var(--pg-${name}, var(--pgd-${name}, ${t ? plainOf(t) : "inherit"}))`;
}

const BEGIN = "/* tokens:begin (generated by packages/core/tokens.ts) */";
const END = "/* tokens:end */";

/** `playground.css` with the generated defaults between the markers. */
export function withDefaults(css: string): string {
  const from = css.indexOf(BEGIN);
  const to = css.indexOf(END);
  if (from < 0 || to < from) throw new Error("playground.css: no tokens markers");
  return `${css.slice(0, from)}${BEGIN}\n${defaultsCss()}\n  ${css.slice(to)}`;
}

/** The table of tokens for `docs/styling.md`. */
export function referenceTable(): string {
  const rows = ALL.map(
    (t) =>
      `| \`--pg-${t.name}\` | ${t.hue ? `\`--pg-${t.hue}\`` : `\`${t.light}\``} | ${
        t.dark === undefined || t.hue ? "" : `\`${t.dark}\``
      } | ${t.doc} |`,
  );
  return `| Token | Light, or derived from | Dark | For |\n|---|---|---|---|\n${rows.join("\n")}`;
}
const TABLE_BEGIN = "<!-- tokens:begin -->";
const TABLE_END = "<!-- tokens:end -->";
export function withReference(md: string): string {
  const from = md.indexOf(TABLE_BEGIN);
  const to = md.indexOf(TABLE_END);
  if (from < 0 || to < from) throw new Error("styling.md: no tokens markers");
  return `${md.slice(0, from)}${TABLE_BEGIN}\n${referenceTable()}\n${md.slice(to)}`;
}

if (import.meta.main) {
  const { readFileSync, writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const root = join(import.meta.dirname, "..", "..");
  const files: [string, (s: string) => string][] = [
    ["packages/solid/playground.css", withDefaults],
    ["docs/styling.md", withReference],
  ];
  for (const [file, make] of files) {
    const path = join(root, file);
    const next = make(readFileSync(path, "utf8"));
    if (process.argv.includes("--write")) writeFileSync(path, next);
    else if (next !== readFileSync(path, "utf8")) {
      console.error(`${file} is not what tokens.ts generates: run it with --write`);
      process.exitCode = 1;
    }
  }
}
