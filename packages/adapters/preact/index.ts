// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `code-playgrounds/preact` (docs/plan.md D87): the three elements as Preact
 * components (`Playground`, `PlaygroundOutput`, `PlaygroundItems`), typed props
 * and events, the hooks, and the JSX types of the bare elements. The components
 * are printed from the elements' API (`packages/adapters/gen`). Preact 11.
 *
 *   <Playground language="python" code={code} onCodeChange={setCode} />
 */
import "./generated/jsx.ts";

export * from "./generated/components.ts";
export { useElementPlayground, usePlaygroundState } from "./hooks.ts";
