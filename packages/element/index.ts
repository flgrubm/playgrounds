/**
 * The element classes without defining them (docs/plan.md D69): a page that
 * wants its own tag names, or to extend one, imports these; `define.js`
 * registers them under the standard names. Also `configure({ base })` and
 * `diagnoseSandbox()`.
 */
export { configure } from "../core/config.ts";
export { diagnoseSandbox } from "../core/sandbox.ts";
export { CodePlayground, CodePlaygroundItems, CodePlaygroundOutput } from "./shells.ts";
