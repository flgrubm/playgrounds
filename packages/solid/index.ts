/**
 * The Solid front end (docs/plan.md D10): shipped as source, with `solid-js`
 * a peer dependency, so a Solid site uses its own Solid. Import
 * `playground.css` once, or write your own on the same classes.
 */
export {
  type ItemsEvent,
  type Origin,
  type Playground as PlaygroundState,
  type PlaygroundOptions,
  createPlayground,
} from "./create-playground.ts";
export * from "./items.tsx";
export { formatBytes, Playground, type PlaygroundProps } from "./Playground.tsx";
export { PlaygroundOutput, type PlaygroundOutputProps } from "./PlaygroundOutput.tsx";
export { Registry, registry } from "../core/registry.ts";
export type { TextChange } from "../core/changes.ts";
