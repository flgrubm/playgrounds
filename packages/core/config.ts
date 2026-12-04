/**
 * What a page sets once (docs/plan.md D69): where its playgrounds are served.
 * A module of its own, so that setting it loads nothing else.
 */
/**
 * Where playgrounds are served when nothing says (D69): beside the element's
 * module in a built directory (the build defines `__PLAYGROUNDS_BUILT__`), else
 * `/playgrounds/`; `configure({ base })` sets it for a page.
 */
declare const __PLAYGROUNDS_BUILT__: boolean | undefined;
let configured: string | undefined;

/** Sets what a page needs once: the default base of its playgrounds. */
export function configure(options: { base?: string | URL }): void {
  if (options.base !== undefined) configured = String(options.base);
}

/** The default base: configured, else beside the built element, else `/playgrounds/`. */
export function defaultBase(): string {
  if (configured !== undefined) return configured;
  if (typeof __PLAYGROUNDS_BUILT__ !== "undefined" && __PLAYGROUNDS_BUILT__)
    return new URL("../", import.meta.url).href;
  return "/playgrounds/";
}
