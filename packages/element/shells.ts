/**
 * The three elements as shells, defined by `define.ts` and exported by
 * `index.ts` without being defined (docs/plan.md D69). Each loads its
 * implementation chunk with its first instance.
 */
import { makeShell } from "./shell.ts";
import { paidiaPlayground, paidiaItems, paidiaOutput } from "./specs.ts";

export const PaidiaPlayground = makeShell(paidiaPlayground);
export const PaidiaOutput = makeShell(paidiaOutput);
export const PaidiaItems = makeShell(paidiaItems);
