/**
 * WCAG contrast of the tokens' colours (docs/plan.md D76, D83), as pure functions:
 * `tokens.test.ts` and `packages/themes` hold the default look and every preset to
 * 4.5:1 with them, and the theme builder shows the ratios live.
 */

export type Rgb = [number, number, number];

/** `#rrggbb` as channels 0 to 255. */
export const hex = (h: string): Rgb =>
  [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as Rgb;

/** Channels as `#rrggbb`. */
export const toHex = (c: Rgb): string =>
  `#${c
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

/** `f` at opacity `a` over `b`: what `color-mix(in oklab, currentColor a%, transparent)` shows. */
export const over = (f: Rgb, b: Rgb, a: number): Rgb =>
  f.map((c, i) => c * a + (b[i] as number) * (1 - a)) as Rgb;

/** Relative luminance (WCAG 2). */
export function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast ratio of two colours, 1 to 21. */
export function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * A token's colour over `ground` on a page whose text is `fg`; undefined for what is not a
 * plain colour (`#rrggbb` or a `currentColor` mix over transparent).
 */
export function colour(value: string, fg: Rgb, ground: Rgb): Rgb | undefined {
  if (/^#[0-9a-f]{6}$/.test(value)) return hex(value);
  const mix = /^color-mix\(in oklab, currentColor (\d+)%, transparent\)$/.exec(value);
  return mix ? over(fg, ground, Number(mix[1]) / 100) : undefined;
}
