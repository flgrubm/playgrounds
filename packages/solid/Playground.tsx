/**
 * A playground: toolbar, editor and output tabs (docs/plan.md D10–D12).
 *
 * On the server it renders a static shell: the code as text, readable and
 * indexable. In the browser the editor replaces it on mount, highlighted at
 * once; nothing large downloads until the reader presses Run, whose label
 * says how much (D12). Classes are `pg-*`, themed by the page's custom
 * properties (`playground.css`); `class` adds the site's own.
 */
import { createEffect, createSignal, For, on, onMount, Show } from "solid-js";
import type { Editor, Keymap } from "../core/editor.ts";
import { registry as defaultRegistry, type Registry } from "../core/registry.ts";
import type { Storage } from "../core/storage.ts";
import type { TextChange } from "../core/changes.ts";
import type { ContextFile } from "../protocol/index.ts";
import {
  createPlayground,
  type ItemsEvent,
  type Playground as PlaygroundState,
} from "./create-playground.ts";
import { PlaygroundOutput } from "./PlaygroundOutput.tsx";

export interface PlaygroundProps {
  language: string;
  code: string;
  context?: ContextFile[];
  registry?: Registry;
  /** Where the playgrounds are served (default `/playgrounds/`); a string, for islands. */
  base?: string;
  class?: string;
  label?: string;
  readOnly?: boolean;
  /** Key bindings: CodeMirror's (default) or Vim's; changing it switches them. */
  keymap?: Keymap;
  /** Keeps the reader's edits (D16): see `PlaygroundOptions`. */
  storage?: Storage;
  storageKey?: string;
  shareId?: string;
  /** For a host with a shared document (D37): see `PlaygroundOptions`. */
  authoritative?: boolean;
  onChange?: (changes: TextChange[], text: string) => void;
  onItems?: (event: ItemsEvent) => void;
  /** Receives the playground's state and methods, once, as it is made. */
  onCreate?: (playground: PlaygroundState) => void;
  /**
   * The outputs its tabs show (D40): all (`"tabs"`, the default), none
   * (`"none"`: the site shows them with `<PlaygroundOutput>`), or these ids.
   */
  outputs?: "tabs" | "none" | readonly string[];
}

/** Bytes as the reader reads them: "840 kB", "2.8 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} kB`;
  return `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`;
}

export function Playground(props: PlaygroundProps) {
  const playground = createPlayground({
    get language() {
      return props.language;
    },
    get code() {
      return props.code;
    },
    ...(props.context ? { context: props.context } : {}),
    ...(props.registry ? { registry: props.registry } : {}),
    ...(props.base ? { base: props.base } : {}),
    ...(props.label ? { label: props.label } : {}),
    ...(props.readOnly ? { readOnly: props.readOnly } : {}),
    ...(props.storage ? { storage: props.storage } : {}),
    ...(props.storageKey ? { storageKey: props.storageKey } : {}),
    ...(props.shareId ? { shareId: props.shareId } : {}),
    ...(props.authoritative ? { authoritative: true } : {}),
    ...(props.onChange ? { onChange: props.onChange } : {}),
    ...(props.onItems ? { onItems: props.onItems } : {}),
  });
  props.onCreate?.(playground);
  const [selected, setSelected] = createSignal<string | undefined>();
  /** The outputs the tabs show. */
  const tabs = () => {
    const all = playground.outputs();
    const wanted = props.outputs ?? "tabs";
    if (wanted === "tabs") return all;
    if (wanted === "none") return [];
    return all.filter((o) => wanted.includes(o.id));
  };
  const current = () => {
    const s = selected();
    return s !== undefined && tabs().some((o) => o.id === s) ? s : tabs()[0]?.id;
  };
  /** Whether the package can run code; a check-only one just activates its server. */
  const runs = () => playground.outputs().some((o) => o.triggers.includes("run"));
  const runLabel = () => {
    const bytes = playground.download();
    const name = playground.language()?.manifest.name ?? props.language;
    if (playground.state().kind === "loading") return `Loading ${name}…`;
    const verb = runs() ? "Run" : "Activate";
    return bytes === undefined ? verb : `${verb} (${name}, ${formatBytes(bytes)})`;
  };
  /** A check-only package's button goes once its server runs. */
  const showButton = () => runs() || playground.state().kind !== "ready";
  let host!: HTMLDivElement;

  const [editor, setEditor] = createSignal<Editor>();
  onMount(() => {
    void playground.attach(host).then(setEditor);
  });
  createEffect(
    on([editor, () => props.keymap], ([e, keymap]) => void e?.setKeymap(keymap ?? "default"), {
      defer: true,
    }),
  );

  const registryOf = () => props.registry ?? defaultRegistry(props.base);

  return (
    <div class={`pg ${props.class ?? ""}`} data-language={props.language}>
      <div class="pg-toolbar" part="toolbar">
        <span class="pg-language">{playground.language()?.manifest.name ?? props.language}</span>
        <Show when={showButton()}>
          <button
            type="button"
            class="pg-run"
            part="run"
            disabled={
              playground.status(current() ?? "run") === "running" ||
              playground.state().kind === "loading"
            }
            onClick={() => {
              if (!runs()) {
                void playground.activate();
                return;
              }
              const c = current();
              const output = c === undefined ? "run" : runOutput(c);
              setSelected(output);
              void playground.run(output);
            }}
          >
            {runLabel()}
          </button>
        </Show>
        <button type="button" class="pg-reset" part="reset" onClick={() => void playground.reset()}>
          Reset
        </button>
        <Show
          when={
            playground.state().kind === "ready" &&
            (playground.state() as { fallback?: string }).fallback
          }
        >
          <span class="pg-note" title={(playground.state() as { fallback?: string }).fallback}>
            JavaScript fallback
          </span>
        </Show>
      </div>
      <div class="pg-editor" part="editor" ref={host}>
        <pre class="pg-static">{props.code}</pre>
      </div>
      <Show when={tabs().length > 0}>
        <div class="pg-tabs" role="tablist" part="tabs">
          <For each={tabs()}>
            {(o) => (
              <button
                type="button"
                role="tab"
                class="pg-tab"
                part="tab"
                aria-selected={current() === o.id}
                onClick={() => setSelected(o.id)}
              >
                {o.title}
              </button>
            )}
          </For>
        </div>
        <Show when={current()} keyed>
          {(id) => (
            <PlaygroundOutput
              playground={playground}
              output={id}
              registry={registryOf()}
              role="tabpanel"
            />
          )}
        </Show>
      </Show>
    </div>
  );

  /** The output Run produces: the selected one if it runs on Run, else `run`. */
  function runOutput(id: string): string {
    const o = playground.outputs().find((x) => x.id === id);
    return o?.triggers.includes("run") ? id : "run";
  }
}
