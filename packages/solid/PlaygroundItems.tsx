/**
 * Items a page holds, drawn as an output pane draws them (docs/plan.md D65,
 * D69): for a page that keeps outputs itself, such as a chat's tabs. Give a
 * `snapshot` (an `ItemsDetail` from `playground-items`, or a stored
 * `OutputSnapshot`; it is checked, and an invalid item is dropped) or plain
 * `items`.
 *
 * Its buttons act only while the snapshot is live in the bound `playground`
 * (this model's own current snapshot of that output, from a run here, not
 * stale), and never with `readonly`; it turns them off itself otherwise. A
 * stored snapshot's `ref`s belong to another session, so it is never live.
 * Links to the editor work while a playground is bound. Drawing needs no
 * engine, no scope and no playground: the package whose grammar and renderers
 * draw it is the snapshot's `language`, else `language`.
 */
import { createEffect, createMemo, For } from "solid-js";
import type { Playground } from "../core/playground.ts";
import { registry as pageRegistry, type Registry } from "../core/registry.ts";
import {
  applyItems,
  type Item,
  type ItemsDetail,
  type OutputSnapshot,
  validateItems,
  validateSnapshot,
} from "../protocol/index.ts";
import { ItemView } from "./items.tsx";
import { useCatalog } from "./language.ts";
import { linkerFor } from "./linker.ts";

export interface PlaygroundItemsProps {
  snapshot?: OutputSnapshot | ItemsDetail | undefined;
  /** Plain items, when there is no snapshot. */
  items?: readonly unknown[] | undefined;
  /** The playground whose editor the items link to and whose runs their buttons act on. */
  playground?: Playground | undefined;
  /** The output the buttons act on (default: the snapshot's). */
  output?: string | undefined;
  readonly?: boolean | undefined;
  /** The package whose renderers draw the items, when the snapshot names none. */
  language?: string | undefined;
  base?: string | undefined;
  chrome?: "full" | "none" | undefined;
  class?: string | undefined;
  /** Called with the validated items' state, for the element's `empty` state. */
  onBound?: ((live: boolean) => void) | undefined;
}

/** The snapshot's items, checked: an invalid one is dropped. */
function checked(props: PlaygroundItemsProps): { items: Item[]; snapshot?: OutputSnapshot } {
  if (props.snapshot !== undefined) {
    const result = validateSnapshot(props.snapshot);
    const snapshot = result.snapshot;
    return snapshot ? { items: applyItems([], snapshot.items), snapshot } : { items: [] };
  }
  const given = Array.isArray(props.items) ? props.items : [];
  // `svg` is what `playground-items` once added to a graph item; the item is the rest.
  const cleaned = given.map((v) => {
    if (v === null || typeof v !== "object") return v;
    const { svg: _svg, ...rest } = v as Record<string, unknown>;
    return rest;
  });
  return { items: applyItems([], validateItems(cleaned).items) };
}

export function PlaygroundItems(props: PlaygroundItemsProps) {
  const content = createMemo(() => checked(props));
  // A memo: the tracked playground notifies at every change, and a new read of the same registry must not redraw the items.
  const registry = createMemo((): Registry => props.playground?.registry ?? pageRegistry(props.base));
  const language = useCatalog(registry, () => content().snapshot?.language ?? props.language);
  const live = createMemo(() => {
    const pg = props.playground;
    const detail = props.snapshot;
    return !!pg && !props.readonly && !!detail && pg.isLive(detail);
  });
  createEffect(
    () => live(),
    (value) => props.onBound?.(value),
  );
  // One linker per playground: a new object at every read would re-run the items' link effects.
  const linker = createMemo(() => {
    const pg = props.playground;
    return pg ? linkerFor(pg, () => content().snapshot?.firstLine) : undefined;
  });
  const output = () => props.output ?? content().snapshot?.output;
  return (
    <div class={["pg", "pg-items", { "pg-bare": props.chrome === "none" }, props.class]} part="items">
      <For each={content().items}>
        {(item) => {
          // One function per item: a new one at every read would redraw it.
          const act = (action: string, args?: unknown) =>
            void props.playground
              ?.act(output() as string, item.id as string, action, args)
              .catch(() => {});
          return (
            <ItemView
              item={item}
              registry={registry()}
              language={language()}
              linker={linker()}
              {...(live() && output() && item.id ? { onAction: act } : {})}
            />
          );
        }}
      </For>
    </div>
  );
}
