/**
 * The element classes without defining them (docs/plan.md D69): a page that
 * wants its own tag names, or to extend one, imports these; `define.js`
 * registers them under the standard names. Also `configure({ base })`,
 * `diagnoseSandbox()`, and `addStyleSheet()` and `setDefaultStyles()`, which
 * style every playground (docs/styling.md).
 */
export { configure } from "../core/config.ts";
export { diagnoseSandbox } from "../core/sandbox.ts";
export { addStyleSheet, setDefaultStyles } from "../core/styles.ts";
export { CodePlayground, CodePlaygroundItems, CodePlaygroundOutput } from "./shells.ts";
