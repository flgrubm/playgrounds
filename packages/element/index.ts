/**
 * The element classes without defining them (docs/plan.md D69): a page that
 * wants its own tag names, or to extend one, imports these; `define.js`
 * registers them under the standard names.
 */
export { configure } from "../core/registry.ts";
export { diagnoseSandbox } from "../core/sandbox.ts";
export { itemsToMarkdown } from "../core/markdown.ts";
export { highlight, highlightRanges, type Token } from "./highlight.ts";
export { CodePlayground, CodePlaygroundItems, CodePlaygroundOutput } from "./shells.ts";
