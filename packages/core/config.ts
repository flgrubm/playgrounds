/**
 * What a page sets once (docs/plan.md D69): where its playgrounds are served.
 * A module of its own, so that setting it loads nothing else.
 */
import type { Catalogue } from "../protocol/messages.ts";

/** Catalogues `configure` was given, until the translation module takes them. */
const pending: Catalogue[] = [];

/**
 * Hands over the catalogues `configure` collected (the translation module calls
 * this when it first needs them). This module imports no other, so the shells,
 * which read `defaultBase`, do not load the translation code with it.
 */
export function takeConfiguredMessages(): Catalogue[] {
  return pending.splice(0);
}

/**
 * Where playgrounds are served when nothing says (D69): beside the element's
 * module in a built directory (the build defines `__PLAYGROUNDS_BUILT__`), else
 * `/playgrounds/`; `configure({ base })` sets it for a page.
 */
declare const __PLAYGROUNDS_BUILT__: boolean | undefined;
let configured: string | undefined;

/**
 * Sets what a page needs once: the default base of its playgrounds, and message
 * catalogues by language tag (`{ de: { run: "Ausführen" } }`, D81).
 */
export function configure(options: {
  base?: string | URL;
  messages?: Record<string, Omit<Catalogue, "$lang">>;
  /** Which language-server client new playgrounds use (D85): `client` (default) or the model's `session`. */
  lsp?: LspMode;
}): void {
  if (options.base !== undefined) configured = String(options.base);
  if (options.lsp !== undefined) lspMode = options.lsp;
  for (const [$lang, texts] of Object.entries(options.messages ?? {}))
    pending.push({ ...texts, $lang });
}

/** The language-server client a playground uses: the editor's library client, or the model's session (D85). */
export type LspMode = "client" | "session";
let lspMode: LspMode = "client";

/**
 * The mode `configure({ lsp })` set, `client` by default. `?pg-lsp=session` in the
 * page's URL chooses the session for that visit (for the tests that run both).
 */
export function defaultLsp(): LspMode {
  if (typeof location !== "undefined" && /[?&]pg-lsp=session(&|$)/.test(location.search))
    return "session";
  return lspMode;
}

/** The default base: configured, else beside the built element, else `/playgrounds/`. */
export function defaultBase(): string {
  if (configured !== undefined) return configured;
  if (typeof __PLAYGROUNDS_BUILT__ !== "undefined" && __PLAYGROUNDS_BUILT__) return builtBase();
  return "/playgrounds/";
}

/**
 * The directory above this module, as a URL. Written with `import.meta.url` in a
 * variable, not as `new URL("../", import.meta.url)`: a bundler reads that literal
 * form as a reference to an asset at build time, and warns that the "file" does
 * not exist. This one is resolved at runtime, as intended.
 */
function builtBase(): string {
  const here = import.meta.url;
  return new URL("../", here).href;
}
