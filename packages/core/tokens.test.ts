import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { ALL, fallback, TOKENS } from "./tokens.ts";
import { sameCss, withDefaults, withReference } from "./tokens-gen.ts";

const root = join(import.meta.dirname, "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

describe("tokens", () => {
  test("playground.css holds the generated defaults", () => {
    const css = read("packages/solid/playground.css");
    expect(sameCss(withDefaults(css), css)).toBe(true);
  });

  test("docs/styling.md holds the generated table", () => {
    const md = read("docs/styling.md");
    expect(withReference(md)).toBe(md);
  });

  test("every token the stylesheet reads has a default", () => {
    const css = read("packages/solid/playground.css");
    const known = new Set(TOKENS.map((t) => t.name));
    for (const [, name] of css.matchAll(/var\(--pg-([a-z0-9-]+),/g))
      if (!/^(x|red|orange|yellow|green|cyan|blue|purple)$/.test(name as string))
        expect(known.has(name as string), name).toBe(true);
  });

  test("a fallback chain ends in the plain value", () => {
    expect(fallback("surface")).toBe(
      "var(--pg-surface, var(--pgd-surface, light-dark(#ffffff, #1e2127)))",
    );
    expect(fallback("unknown")).toBe("var(--pg-unknown, var(--pgd-unknown, inherit))");
  });
});

/** WCAG contrast of the default text colours on the default editor ground (docs/plan.md D76). */
describe("contrast", () => {
  type Rgb = [number, number, number];
  const hex = (h: string): Rgb =>
    [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as Rgb;
  /** `f` at opacity `a` over `b`: what `color-mix(in oklab, currentColor a%, transparent)` shows. */
  const over = (f: Rgb, b: Rgb, a: number): Rgb =>
    f.map((c, i) => c * a + (b[i] as number) * (1 - a)) as Rgb;
  const luminance = (c: Rgb) => {
    const [r, g, b] = c.map((v) => {
      const x = v / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    }) as Rgb;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: Rgb, b: Rgb) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
  };
  /** A token's colour over `ground` on a page whose text is `fg`; undefined for what is not a plain colour. */
  const colour = (value: string, fg: Rgb, ground: Rgb): Rgb | undefined => {
    if (/^#[0-9a-f]{6}$/.test(value)) return hex(value);
    const mix = /^color-mix\(in oklab, currentColor (\d+)%, transparent\)$/.exec(value);
    return mix ? over(fg, ground, Number(mix[1]) / 100) : undefined;
  };

  /** A white page with near-black text and a dark one with near-white text; a cream and a blue-black page too. */
  const pages = [
    { name: "white", bg: "#ffffff", fg: "#111111", dark: false },
    { name: "cream", bg: "#faf6ee", fg: "#222222", dark: false },
    { name: "dark", bg: "#121212", fg: "#eeeeee", dark: true },
    { name: "blue-black", bg: "#0d1117", fg: "#e6edf3", dark: true },
  ];
  /** Text on the editor ground: syntax, muted text (placeholder, status, language), line numbers, statuses, hues, ANSI. */
  const TEXT =
    /^(muted|gutter|error|warning|ok|info|accent|token-(?!variable|punctuation).*|ansi-\d+|red|orange|yellow|green|cyan|blue|purple)$/;
  /** What the editor also draws on the current line's tint. */
  const EDITOR = /^(muted|gutter|token-.*)$/;

  for (const page of pages) {
    test(`default text colours reach 4.5:1 on a ${page.name} page`, () => {
      const fg = hex(page.fg);
      const ground = over(fg, hex(page.bg), 0.04);
      const line = over(fg, ground, 0.05);
      const low: string[] = [];
      let seen = 0;
      for (const t of ALL) {
        if (!TEXT.test(t.name)) continue;
        const value = page.dark && t.dark ? t.dark : t.light;
        const grounds = EDITOR.test(t.name)
          ? ([
              [ground, "ground"],
              [line, "current line"],
            ] as const)
          : ([[ground, "ground"]] as const);
        for (const [on, label] of grounds) {
          const c = colour(value, fg, on);
          if (!c) continue;
          seen++;
          const r = ratio(c, on);
          if (r < 4.5) low.push(`${t.name} on the ${label}: ${r.toFixed(2)}`);
        }
      }
      expect(seen).toBeGreaterThan(30);
      expect(low).toEqual([]);
    });
  }

  test("the Run button's text reads on the accent", () => {
    const accent = ALL.find((t) => t.name === "accent");
    const fg = ALL.find((t) => t.name === "accent-fg");
    for (const dark of [false, true]) {
      const a = hex((dark ? accent?.dark : accent?.light) as string);
      const f = hex((dark ? fg?.dark : fg?.light) as string);
      expect(ratio(a, f)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
