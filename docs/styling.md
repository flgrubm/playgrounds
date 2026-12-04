# Styling

The elements are styled with custom properties. Set any `--pg-<name>` on an element or on an
ancestor (a stylesheet, `:root`, a wrapper) to restyle it; nothing needs an inline `style`
attribute.

```css
:root {
  color-scheme: light dark; /* follow the reader's system */
}
code-playground {
  --pg-accent: rebeccapurple;
  --pg-radius: 2px;
}
```

## Light and dark

Colours are `light-dark()` values, so they follow the `color-scheme` of the element. A page
chooses it: `color-scheme: light dark` follows the reader's system, `color-scheme: dark` forces
dark, and with none set the playground is light. A theme switch on the page needs no code here:
change `color-scheme` (or whatever sets it) and the editor, the outputs and drawn items follow.

## Hues

Seven hues (`--pg-red`, `--pg-orange`, `--pg-yellow`, `--pg-green`, `--pg-cyan`, `--pg-blue`,
`--pg-purple`) are the base of the other colours: errors and keywords are red, the accent and
links blue, and so on. Setting one recolours everything derived from it; setting a derived
token (`--pg-error`) changes only that.

## Tokens

<!-- tokens:begin -->
| Token | Light, or derived from | Dark | For |
|---|---|---|---|
| `--pg-red` | `#cf222e` | `#ff7b72` | Red: errors, keywords, deletions. |
| `--pg-orange` | `#953800` | `#ffa657` | Orange: parameters, changes. |
| `--pg-yellow` | `#9a6700` | `#d29922` | Yellow: warnings. |
| `--pg-green` | `#1a7f37` | `#3fb950` | Green: success, insertions. |
| `--pg-cyan` | `#1b7c83` | `#39c5cf` | Cyan. |
| `--pg-blue` | `#0969da` | `#4493f8` | Blue: accent, links, constants. |
| `--pg-purple` | `#8250df` | `#d2a8ff` | Purple: functions. |
| `--pg-bg` | `#ffffff` | `#0d1117` | Background. |
| `--pg-fg` | `#1f2328` | `#e6edf3` | Text. |
| `--pg-muted` | `#6e7781` | `#8d96a0` | Secondary text. |
| `--pg-border` | `#d0d7de` | `#30363d` | Borders. |
| `--pg-code-bg` | `#f6f8fa` | `#161b22` | Code and output background. |
| `--pg-accent` | `--pg-blue` |  | Run button, focus. |
| `--pg-accent-fg` | `#ffffff` | `#0d1117` | Text on the accent. |
| `--pg-error` | `--pg-red` |  | Errors. |
| `--pg-warning` | `--pg-yellow` |  | Warnings. |
| `--pg-ok` | `--pg-green` |  | Success. |
| `--pg-info` | `--pg-blue` |  | Information. |
| `--pg-radius` | `6px` |  | Corner radius. |
| `--pg-gap` | `0.5rem` |  | Spacing. |
| `--pg-font` | `system-ui, sans-serif` |  | Interface font. |
| `--pg-font-mono` | `ui-monospace, "SFMono-Regular", Menlo, monospace` |  | Code font. |
| `--pg-active-line` | `rgba(127, 127, 127, 0.08)` | `rgba(255, 255, 255, 0.06)` | The editor's current line. |
| `--pg-linked` | `rgba(212, 167, 44, 0.35)` | `rgba(187, 128, 9, 0.45)` | Code linked to a hovered item. |
| `--pg-marked` | `rgba(9, 105, 218, 0.18)` | `rgba(68, 147, 248, 0.25)` | Code marked by `mark()`. |
| `--pg-token-keyword` | `--pg-red` |  | Keywords. |
| `--pg-token-string` | `#0a3069` | `#a5d6ff` | Strings. |
| `--pg-token-string-expression` | `#0a3069` | `#a5d6ff` | Expressions inside strings. |
| `--pg-token-comment` | `#6e7781` | `#8b949e` | Comments. |
| `--pg-token-constant` | `--pg-blue` |  | Constants. |
| `--pg-token-parameter` | `--pg-orange` |  | Parameters. |
| `--pg-token-function` | `--pg-purple` |  | Functions. |
| `--pg-token-type` | `--pg-purple` |  | Types. |
| `--pg-token-variable` | `inherit` |  | Variables: the text colour. |
| `--pg-token-punctuation` | `inherit` |  | Punctuation: the text colour. |
| `--pg-token-link` | `--pg-blue` |  | Links. |
| `--pg-token-inserted` | `--pg-green` |  | Insertions. |
| `--pg-token-deleted` | `--pg-red` |  | Deletions. |
| `--pg-token-changed` | `--pg-orange` |  | Changes. |
| `--pg-ansi-0` | `#24292f` | `#484f58` | ANSI colour 0. |
| `--pg-ansi-1` | `--pg-red` |  | ANSI colour 1. |
| `--pg-ansi-2` | `--pg-green` |  | ANSI colour 2. |
| `--pg-ansi-3` | `--pg-yellow` |  | ANSI colour 3. |
| `--pg-ansi-4` | `--pg-blue` |  | ANSI colour 4. |
| `--pg-ansi-5` | `--pg-purple` |  | ANSI colour 5. |
| `--pg-ansi-6` | `--pg-cyan` |  | ANSI colour 6. |
| `--pg-ansi-7` | `#6e7781` | `#b1bac4` | ANSI colour 7. |
| `--pg-ansi-8` | `#57606a` | `#6e7681` | ANSI colour 8. |
| `--pg-ansi-9` | `#a40e26` | `#ffa198` | ANSI colour 9. |
| `--pg-ansi-10` | `#1a7f37` | `#56d364` | ANSI colour 10. |
| `--pg-ansi-11` | `#633c01` | `#e3b341` | ANSI colour 11. |
| `--pg-ansi-12` | `#218bff` | `#79c0ff` | ANSI colour 12. |
| `--pg-ansi-13` | `#a475f9` | `#d2a8ff` | ANSI colour 13. |
| `--pg-ansi-14` | `#3192aa` | `#56d4dd` | ANSI colour 14. |
| `--pg-ansi-15` | `#8c959f` | `#ffffff` | ANSI colour 15. |
<!-- tokens:end -->

Syntax colours also apply to code a page highlighted with `highlight()`: give the wrapper the
class `pg-code`.

The table is generated from `packages/core/tokens.ts`.
