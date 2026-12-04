/**
 * The three elements as shells, defined by `define.ts` and exported by
 * `index.ts` without being defined (docs/plan.md D69). Each loads its
 * implementation chunk with its first instance.
 */
import { makeShell } from "./shell.ts";
import { codePlayground, codePlaygroundItems, codePlaygroundOutput } from "./specs.ts";

export const CodePlayground = makeShell(codePlayground);
export const CodePlaygroundOutput = makeShell(codePlaygroundOutput);
export const CodePlaygroundItems = makeShell(codePlaygroundItems);
