/**
 * A playground: toolbar, editor and output tabs (docs/plan.md D10–D12).
 *
 * On the server it renders a static shell: the code as text, readable and
 * indexable. In the browser the editor replaces it on mount, highlighted at
 * once; nothing large downloads until the reader presses Run, whose label
 * says how much (D12). Classes are `pg-*`, themed by the page's custom
 * properties (`playground.css`); `class` adds the site's own.
 *
 * The props that make the playground (its language, code, files, registry,
 * storage, callbacks) are read once, when it is made: an editor keeps the
 * reader's text, and a new language is a new playground. `keymap`, `outputs`
 * and `class` follow their props.
 */
import {
  createEffect,
  createSignal,
  createUniqueId,
  For,
  onSettled,
  Show,
  untrack,
} from "solid-js";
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
  /** Playgrounds share an engine only within a scope (D63); see `PlaygroundOptions`. */
  scope?: string;
  class?: string;
  label?: string;
  readOnly?: boolean;
  /** Key bindings: CodeMirror's (default) or Vim's; changing it switches them. */
  keymap?: Keymap;
  /** Keeps the reader's edits (D16): see `PlaygroundOptions`. */
  storage?: Storage;
  storageKey?: string;
  shareId?: string;
  /** For a host with a shared document (D38): see `PlaygroundOptions`. */
  authoritative?: boolean;
  /** Code before the reader's (D49): see `PlaygroundOptions`. */
  prelude?: string;
  /**
   * `none`: the editor alone, without the toolbar, tabs and outputs (D65), for
   * a page that draws its own controls and outputs (`run()`, panes, events).
   */
  chrome?: "full" | "none";
  /** What starts the engine besides Run: `edit` or `focus` (D61); see `PlaygroundOptions`. */
  start?: "run" | "edit" | "focus";
  setup?: string;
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
  // Read once, as the comment above says: the playground follows none of these.
  const playground = untrack(() => {
    const made = createPlayground({
      language: props.language,
      code: props.code,
      ...(props.context ? { context: props.context } : {}),
      ...(props.registry ? { registry: props.registry } : {}),
      ...(props.base ? { base: props.base } : {}),
      ...(props.scope ? { scope: props.scope } : {}),
      ...(props.label ? { label: props.label } : {}),
      ...(props.readOnly ? { readOnly: props.readOnly } : {}),
      ...(props.storage ? { storage: props.storage } : {}),
      ...(props.storageKey ? { storageKey: props.storageKey } : {}),
      ...(props.shareId ? { shareId: props.shareId } : {}),
      ...(props.authoritative ? { authoritative: true } : {}),
      ...(props.prelude ? { prelude: props.prelude } : {}),
      ...(props.setup ? { setup: props.setup } : {}),
      ...(props.start ? { start: props.start } : {}),
      ...(props.onChange ? { onChange: props.onChange } : {}),
      ...(props.onItems ? { onItems: props.onItems } : {}),
    });
    props.onCreate?.(made);
    return made;
  });
  const [selected, setSelected] = createSignal<string | undefined>();
  const uid = createUniqueId();
  const tabId = (output: string) => `${uid}-tab-${output}`;
  const panelId = `${uid}-panel`;
  /** The outputs the tabs show. */
  const tabs = () => {
    const all = playground.outputs();
    const wanted = props.chrome === "none" ? "none" : (props.outputs ?? "tabs");
    if (wanted === "tabs") return all;
    if (wanted === "none") return [];
    return all.filter((o) => wanted.includes(o.id));
  };
  const current = () => {
    const s = selected();
    return s !== undefined && tabs().some((o) => o.id === s) ? s : tabs()[0]?.id;
  };
  /** The outputs Run produces (D56). */
  const runOutputs = () => playground.outputs().filter((o) => o.triggers.includes("run"));
  /** Whether the package can run code; a check-only one just activates its server. */
  const runs = () => runOutputs().length > 0;
  const runLabel = () => {
    const bytes = playground.download();
    const name = playground.language()?.manifest.name ?? props.language;
    if (playground.state().kind === "loading") return `Loading ${name}…`;
    const verb = runs() ? "Run" : "Activate";
    return bytes === undefined ? verb : `${verb} (${name}, ${formatBytes(bytes)})`;
  };
  /** Why the engine runs without its preferred build, if it does. */
  const fallback = () => {
    const state = playground.state();
    return state.kind === "ready" ? state.fallback : undefined;
  };
  /** What a screen reader hears of the playground's state: loading, running, how a run ended (D61). */
  const said = () => {
    const name = playground.language()?.manifest.name ?? props.language;
    if (playground.state().kind === "loading") return `Loading ${name}…`;
    const statuses = runOutputs().map((o) => playground.status(o.id));
    if (statuses.includes("running")) return "Running…";
    if (statuses.includes("timeout")) return "Stopped: it ran too long.";
    if (statuses.includes("failed")) return "Could not run.";
    if (statuses.includes("error")) return "Finished with an error.";
    if (statuses.includes("ok")) return "Finished.";
    return "";
  };
  /** A check-only package's button goes once its server runs. */
  const showButton = () => runs() || playground.state().kind !== "ready";
  let host!: HTMLDivElement;

  const [editor, setEditor] = createSignal<Editor>();
  onSettled(() => {
    void playground.attach(host).then((e) => setEditor(() => e));
    // A Run pressed before the island hydrated, kept on the island (packages/astro, D61).
    const island = host.closest("astro-island");
    if (island?.hasAttribute("data-pg-pressed")) {
      island.removeAttribute("data-pg-pressed");
      void playground.runAll();
    }
  });
  createEffect(
    () => [editor(), props.keymap ?? "default"] as const,
    ([e, keymap]) => void e?.setKeymap(keymap),
  );

  const registryOf = () => props.registry ?? defaultRegistry(props.base, props.scope);

  return (
    <div
      class={["pg", { "pg-bare": props.chrome === "none" }, props.class]}
      data-language={props.language}
    >
      <span class="pg-sr" role="status">
        {said()}
      </span>
      <Show when={props.chrome !== "none"}>
      <div class="pg-toolbar" part="toolbar">
        <span class="pg-language">{playground.language()?.manifest.name ?? props.language}</span>
        <Show when={showButton()}>
          <button
            type="button"
            class="pg-run"
            part="run"
            disabled={
              runOutputs().some((o) => playground.status(o.id) === "running") ||
              playground.state().kind === "loading"
            }
            onClick={() => {
              // A press kept on the island (see onSettled) is this one.
              host.closest("astro-island")?.removeAttribute("data-pg-pressed");
              // Show a tab Run fills: the selected one if Run produces it, else the first.
              const first = runOutputs()[0]?.id;
              if (first !== undefined && !runOutputs().some((o) => o.id === current()))
                setSelected(first);
              void playground.runAll();
            }}
          >
            {runLabel()}
          </button>
        </Show>
        <button type="button" class="pg-reset" part="reset" onClick={() => void playground.reset()}>
          Reset
        </button>
        <Show when={fallback()}>
          <span class="pg-note" title={fallback()}>
            JavaScript fallback
          </span>
        </Show>
      </div>
      </Show>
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
                id={tabId(o.id)}
                class="pg-tab"
                part="tab"
                aria-selected={current() === o.id ? "true" : "false"}
                aria-controls={panelId}
                tabindex={current() === o.id ? 0 : -1}
                onClick={() => setSelected(o.id)}
                onKeyDown={(event) => moveTab(event, o.id)}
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
              id={panelId}
              labelledBy={tabId(id)}
            />
          )}
        </Show>
      </Show>
    </div>
  );

  /** Arrow keys, Home and End move between the tabs, as the tabs pattern asks. */
  function moveTab(event: KeyboardEvent, from: string): void {
    const ids = tabs().map((o) => o.id);
    const at = ids.indexOf(from);
    const to = {
      ArrowRight: ids[(at + 1) % ids.length],
      ArrowLeft: ids[(at - 1 + ids.length) % ids.length],
      Home: ids[0],
      End: ids[ids.length - 1],
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    setSelected(to);
    (event.currentTarget as HTMLElement).parentElement
      ?.querySelector<HTMLElement>(`[id="${tabId(to)}"]`)
      ?.focus();
  }

}
