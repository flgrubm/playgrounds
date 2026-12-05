// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Every word the view says about itself (docs/plan.md D81): the type of a
 * catalogue, the English catalogue, and what a check of a translation needs.
 *
 * A catalogue is a flat record from a key to a text. A text has `{name}`
 * placeholders and nothing else: no markup, no logic. A plural is a family of
 * keys, `key_one`, `key_other` and, where the language has them, `key_zero`,
 * `key_two`, `key_few`, `key_many` (the suffixes are `Intl.PluralRules`'s
 * categories); the placeholder `{count}` is the number. A key a catalogue
 * lacks is English. Messages are text, never markup.
 */

/** The English catalogue's shape. Each key's comment is the note for translators. */
export interface Messages {
  // ---- The toolbar
  /** Button that runs the program. */
  run: string;
  /** Button that starts the language's tools when the language has nothing to run. */
  activate: string;
  /** The Run button before the download: {name} is the language, {size} the download ("2.8 MB"). */
  runSized: string;
  /** The Activate button before the download: {name} is the language, {size} the download. */
  activateSized: string;
  /** The button while the language downloads and starts: {name} is the language. */
  loadingLanguage: string;
  /** Button that stops a running program. */
  stop: string;
  /** Button that puts the original code back. */
  reset: string;
  /** Name of the menu of example programs, and its first entry. */
  examples: string;
  /** Checkbox: use Vim's key bindings in the editor. */
  vimKeys: string;
  /** Note: the engine runs as plain JavaScript because this browser lacks something. */
  jsFallback: string;
  /** Tooltip of that note: {features} is a list of browser features. */
  missingFeatures: string;
  /** Name of the row of tabs, one per output. */
  outputsLabel: string;
  /** Name of an example without a title: {n} is its place in the list. */
  exampleN: string;

  // ---- The status line
  /** {name} in a sentence when the language's name is not known yet. */
  theLanguage: string;
  /** The language package could not be fetched or is not valid. */
  packageNotLoaded: string;
  /** The language downloads: {name} is the language. */
  downloading: string;
  /** The same with progress: {percent} is a percentage ("42%"). */
  downloadingPercent: string;
  /** The engine starts: {name} is the language. */
  starting: string;
  /** The engine starts again after a stop: {name} is the language. */
  restarting: string;
  /** The engine did not start. */
  engineFailed: string;
  /** The language server (the part that gives hints and errors) starts. */
  serverStarting: string;
  /** The language server stopped working. */
  serverFailed: string;

  // ---- Runs
  /** The step a run is in when it has not named one. */
  running: string;
  /** A step in progress: {what} is its name. */
  progress: string;
  /** A step in progress for a while: {what} is its name, {time} how long ("12 s"). */
  progressTime: string;
  /** A run was stopped because it took too long, step and time unknown. */
  timedOut: string;
  /** A run was stopped: {time} is the limit. */
  timedOutOver: string;
  /** A run was stopped: {step} is the step that took too long. */
  timedOutStep: string;
  /** A run was stopped: {step} is the step, {time} the limit. */
  timedOutStepOver: string;
  /** A run could not start or crashed. */
  couldNotRun: string;
  /** The same with the reason: {message} is what went wrong. */
  couldNotRunWhy: string;
  /** The reader stopped a run. */
  stopped: string;
  /** What a screen reader hears while a run is in progress. */
  srRunning: string;
  /** What a screen reader hears when a run was stopped for taking too long. */
  srTimedOut: string;
  /** What a screen reader hears when a run ended with an error. */
  srError: string;
  /** What a screen reader hears when a run ended well. */
  srFinished: string;

  // ---- An output
  /** The button of an output while the language loads. */
  loading: string;
  /** Button that computes an output again. */
  refresh: string;
  /** Shown in an output that Run has not filled yet. */
  pressRun: string;
  /** Shown while a graph is laid out. */
  layingOutGraph: string;
  /** Button that saves a graph as an image file. */
  downloadSvg: string;
  /** Screen-reader name of a graph: one node. */
  graphLabel_one: string;
  /** Screen-reader name of a graph: {count} nodes. */
  graphLabel_other: string;
  /** A test that passed, said before its name (screen readers). */
  passed: string;
  /** A test that failed, said before its name (screen readers). */
  failed: string;
  /** The place of a message that is in the code shown before the reader's own. */
  prelude: string;
  /** An output of a kind the page cannot draw: {kind} is the kind (a MIME type). */
  needsRenderer: string;

  // ---- The editor
  /** Name of the code field (screen readers). */
  editorLabel: string;
  /** Button that shows or hides the code before the reader's own: one line. */
  preludeToggle_one: string;
  /** The same, {count} lines. */
  preludeToggle_other: string;
  /** Instruction read with the code field: the keys that leave it. */
  keysIndent: string;
  /** Instruction: {mod} is the name of the modifier key. */
  keysType: string;
  /** Instruction: {mod} is the name of the modifier key. */
  keysRun: string;
  /** The Control key's name. */
  modControl: string;
  /** The Command key's name (Apple keyboards). */
  modCommand: string;
  /** What a screen reader hears when the type at the cursor is asked for and the language server is not running. */
  nothingYet: string;

  // ---- Numbers
  /** A size in bytes: {n} is a number. */
  sizeB: string;
  /** A size in kilobytes (1000 bytes). */
  sizeKB: string;
  /** A size in megabytes. */
  sizeMB: string;
  /** A time under a minute: {s} seconds. Used when the browser has no `Intl.DurationFormat`. */
  durationSeconds: string;
  /** A time from a minute: {m} minutes, {s} seconds. */
  durationMinutes: string;
}

/** The keys that are one plural family: `graphLabel`, `preludeToggle`. */
type PluralBase<K extends string> = K extends `${infer B}_${"one" | "other"}` ? B : never;
/** The names of the plural families. */
export type PluralKey = PluralBase<keyof Messages>;
/** The names `t()` takes: every key that is not a plural suffix, and each family. */
export type MessageKey = Exclude<keyof Messages, `${string}_${"one" | "other"}`> | PluralKey;

/** The categories beyond `one` and `other` a language may need. */
export type ExtraCategory = "zero" | "two" | "few" | "many";

/** A catalogue: the keys it translates; `$lang` names its language. */
export type Catalogue = Partial<Messages> &
  Partial<Record<`${PluralKey}_${ExtraCategory}`, string>> & {
    /** A BCP 47 tag, `de` or `pt-BR`. */
    $lang: string;
  };

/** What a translator of one element may override: texts only. */
export type MessageOverrides = Partial<Omit<Catalogue, "$lang">>;

/** The English catalogue: the one that is always there. */
export const english: Messages = {
  run: "Run",
  activate: "Activate",
  runSized: "Run ({name}, {size})",
  activateSized: "Activate ({name}, {size})",
  loadingLanguage: "Loading {name}…",
  stop: "Stop",
  reset: "Reset",
  examples: "Examples",
  vimKeys: "Vim keys",
  jsFallback: "JavaScript fallback",
  missingFeatures: "This browser lacks {features}",
  outputsLabel: "Outputs",
  exampleN: "Example {n}",

  theLanguage: "the language",
  packageNotLoaded: "The package did not load.",
  downloading: "Downloading {name}…",
  downloadingPercent: "Downloading {name}… {percent}",
  starting: "Starting {name}…",
  restarting: "Restarting {name}…",
  engineFailed: "The engine could not start.",
  serverStarting: "Starting the language server…",
  serverFailed: "The language server failed.",

  running: "Running",
  progress: "{what}…",
  progressTime: "{what}… {time}",
  timedOut: "Stopped: it took too long. The engine was restarted.",
  timedOutOver: "Stopped: it took too long (over {time}). The engine was restarted.",
  timedOutStep: "Stopped: {step} took too long. The engine was restarted.",
  timedOutStepOver: "Stopped: {step} took too long (over {time}). The engine was restarted.",
  couldNotRun: "Could not run.",
  couldNotRunWhy: "Could not run: {message}",
  stopped: "Stopped.",
  srRunning: "Running…",
  srTimedOut: "Stopped: it ran too long.",
  srError: "Finished with an error.",
  srFinished: "Finished.",

  loading: "Loading…",
  refresh: "Refresh",
  pressRun: "Press Run.",
  layingOutGraph: "Laying out the graph…",
  downloadSvg: "Download SVG",
  graphLabel_one: "A graph of {count} node",
  graphLabel_other: "A graph of {count} nodes",
  passed: "Passed:",
  failed: "Failed:",
  prelude: "prelude",
  needsRenderer: "This output needs a renderer the page does not have ({kind}).",

  editorLabel: "Code",
  preludeToggle_one: "Prelude ({count} line)",
  preludeToggle_other: "Prelude ({count} lines)",
  keysIndent: "Tab indents; Escape, then Tab, leaves the editor.",
  keysType: "{mod}+I reads the type at the cursor.",
  keysRun: "{mod}+Enter runs the code.",
  modControl: "Control",
  modCommand: "Command",
  nothingYet: "Nothing yet: the language server is not running.",

  sizeB: "{n} B",
  sizeKB: "{n} kB",
  sizeMB: "{n} MB",
  durationSeconds: "{s} s",
  durationMinutes: "{m} min {s} s",
};

/** Every key of the English catalogue, in order. */
export const messageKeys = Object.keys(english) as (keyof Messages)[];

/** The `{name}`s a text uses, sorted and without repeats. */
export function placeholdersOf(text: string): string[] {
  return [
    ...new Set([...text.matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)].map((m) => m[1] as string)),
  ].sort();
}

/** The plural families of the English catalogue: `graphLabel`, `preludeToggle`. */
export const pluralKeys: readonly PluralKey[] = [
  ...new Set(messageKeys.flatMap((k) => (k.endsWith("_one") ? [k.slice(0, -4)] : []))),
] as PluralKey[];

/** The plural categories `Intl.PluralRules` can return. */
export const pluralCategories = ["zero", "one", "two", "few", "many", "other"] as const;

/**
 * What is wrong with a catalogue, as sentences (empty when it is sound): a key that
 * does not exist, a text that is not a string, placeholders that differ from
 * English's, a plural family without its `other`. A missing key is not wrong (it
 * falls back to English); `complete` makes it so, for a catalogue that ships.
 */
export function checkCatalogue(
  catalogue: Catalogue,
  options: { complete?: boolean } = {},
): string[] {
  const problems: string[] = [];
  const known = new Set<string>(messageKeys);
  const families = new Set<string>(pluralKeys);
  const entries = Object.entries(catalogue).filter(([key]) => key !== "$lang");
  if (typeof catalogue.$lang !== "string" || catalogue.$lang === "")
    problems.push("$lang is missing");
  for (const [key, value] of entries) {
    const cut = key.lastIndexOf("_");
    const base = cut < 0 ? key : key.slice(0, cut);
    const suffix = cut < 0 ? "" : key.slice(cut + 1);
    const category = (pluralCategories as readonly string[]).includes(suffix) && families.has(base);
    if (!known.has(key) && !category) {
      problems.push(`${key}: no such key`);
      continue;
    }
    if (typeof value !== "string") {
      problems.push(`${key}: not a string`);
      continue;
    }
    // A plural text may say its number in words, so {count} is free there.
    const names = (text: string) =>
      placeholdersOf(text).filter((p) => !(category && p === "count"));
    const reference = (english as unknown as Record<string, string>)[
      known.has(key) ? key : `${base}_other`
    ] as string;
    const want = names(reference);
    const have = names(value);
    if (want.join() !== have.join())
      problems.push(
        `${key}: placeholders {${have.join("}, {")}} differ from English's {${want.join("}, {")}}`,
      );
  }
  for (const family of pluralKeys)
    if (entries.some(([k]) => k.startsWith(`${family}_`)) && !(`${family}_other` in catalogue))
      problems.push(`${family}_other: a plural family needs its other`);
  if (options.complete)
    for (const key of messageKeys) if (!(key in catalogue)) problems.push(`${key}: missing`);
  return problems;
}
