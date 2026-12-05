/**
 * Catalogues for tests only (docs/plan.md D81): not exported by the package.
 *
 * - `de`: a few real German texts (the rest is English), a left-to-right second language.
 * - `ar-XB`: a pseudo-locale for right-to-left. Every text is English written in Arabic
 *   letters (unreadable on purpose), every plural family has all six Arabic categories,
 *   each ending in its own letter so that a test sees which one was chosen.
 */
import { type Catalogue, english, messageKeys, pluralKeys } from "../protocol/messages.ts";

export const german: Catalogue = {
  $lang: "de",
  run: "Ausführen",
  stop: "Stopp",
  reset: "Zurücksetzen",
  examples: "Beispiele",
  runSized: "Ausführen ({name}, {size})",
  loadingLanguage: "{name} wird geladen…",
  pressRun: "Zum Ausführen auf „Ausführen“ drücken.",
  vimKeys: "Vim-Tasten",
  downloading: "{name} wird heruntergeladen…",
  downloadingPercent: "{name} wird heruntergeladen… {percent}",
  starting: "{name} wird gestartet…",
  preludeToggle_one: "Vorspann ({count} Zeile)",
  preludeToggle_other: "Vorspann ({count} Zeilen)",
  graphLabel_one: "Ein Graph mit {count} Knoten",
  graphLabel_other: "Ein Graph mit {count} Knoten",
  sizeKB: "{n} KB",
  sizeMB: "{n} MB",
  durationSeconds: "{s} Sek.",
  durationMinutes: "{m} Min. {s} Sek.",
  editorLabel: "Code",
  srFinished: "Fertig.",
  srRunning: "Läuft…",
};

const ARABIC = "ابتثجحخدذرزسشصضطظعغفقكلمنهوي";
const CATEGORY_LETTER = { zero: "٠", one: "١", two: "٢", few: "٣", many: "٤", other: "٥" } as const;

/** English text in Arabic letters; placeholders and punctuation stay. */
function arabic(text: string): string {
  let out = "";
  let depth = 0;
  for (const ch of text) {
    if (ch === "{") depth++;
    if (depth === 0 && /[A-Za-z]/.test(ch))
      out += ARABIC[(ch.toLowerCase().charCodeAt(0) - 97) % ARABIC.length];
    else out += ch;
    if (ch === "}") depth--;
  }
  return out;
}

/** The right-to-left pseudo-locale: every key, with the Arabic plural categories. */
export function pseudoRtl(): Catalogue {
  const texts = english as unknown as Record<string, string>;
  const out: Record<string, string> = { $lang: "ar-XB" };
  const families = new Set<string>(pluralKeys);
  for (const key of messageKeys) {
    const cut = key.lastIndexOf("_");
    if (cut > 0 && families.has(key.slice(0, cut))) continue;
    out[key] = arabic(texts[key] as string);
  }
  for (const family of pluralKeys)
    for (const [category, letter] of Object.entries(CATEGORY_LETTER))
      out[`${family}_${category}`] = `${arabic(texts[`${family}_other`] as string)} ${letter}`;
  return out as unknown as Catalogue;
}
