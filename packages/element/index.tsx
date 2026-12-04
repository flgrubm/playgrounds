/// <reference types="vite/client" />
/**
 * `<code-playground>`: the Solid UI as a custom element, Solid bundled
 * inside, for any page (docs/plan.md D10–D11).
 *
 *   <script type="module" src="/playgrounds/element/code-playground.js"></script>
 *   <code-playground language="ocaml">let x = 1</code-playground>
 *
 * Attributes: `language` (a package id or alias), `base` (where the
 * packages are; default `/playgrounds/`), `scope` (playgrounds share their
 * language's engine, which runs all their code, only within a scope: give
 * playgrounds whose authors do not trust each other different scopes; D63),
 * `chrome="none"` (the editor alone, without toolbar, tabs and outputs, for a
 * page that draws its own; D65; see also `<code-playground-items>`,
 * `highlight()` and `itemsToMarkdown()` below),
 * `label` (the editor's accessible
 * name), `readonly`, `keymap="vim"` (Vim's key bindings, loaded on first
 * use; changing the attribute switches them), `start="edit"` or `start="focus"`
 * (the reader's first edit, or the editor taking focus, starts the language
 * server, not only Run; D61), and `storage="browser"` (IndexedDB) or
 * `storage="local"` (localStorage, D61), which keep the reader's edits in
 * this browser under the page's path and the element's `id`. The `id` also names it in share links (`#pg.<id>=…`), which
 * pre-fill it. The code is the element's text, so it shows before the script
 * runs and without it. The UI lives in a shadow root with a
 * constructed stylesheet, so no page policy is involved; restyle it with
 * `--pg-*` custom properties and `::part(toolbar|run|reset|editor|tabs|tab|output)`.
 *
 * Outputs anywhere on the page (D40): `outputs` chooses what the element's
 * tabs show (`tabs`, the default: all; `none`; or ids, `outputs="run lines"`),
 * and `<code-playground-output>` shows one output of the playground its
 * `for` names, wherever it is placed, styled on its own:
 *
 *   <code-playground id="p1" language="ocaml" outputs="none">…</code-playground>
 *   <code-playground-output for="p1" output="run" controls></code-playground-output>
 *
 * `controls` adds the output's title and a Run button. The pane reflects
 * `data-output` and `data-status` (`idle`, `running`, `ok`, `error`,
 * `timeout`, `failed`) for the page's CSS; inside, it has the same
 * `--pg-*` tokens and `::part(output|toolbar|title|run|status)`.
 *
 * For a host that keeps the code and outputs in a shared document (D38):
 *
 *   el.code = "…"             before connecting: the code (the text is then not read);
 *                             after: replaces the text as a remote change
 *   el.applyChanges(changes)  another writer's `{ from, to, insert }[]`, as remote changes
 *   el.seed(output, items)    shows stored items (queued until the package loads)
 *   el.activate()            starts the engine and connects the editor's language
 *                             server, running nothing: as a check-only package's
 *                             Activate button; for a reader's action only (D5, D54)
 *   el.run(output?, args?)    runs as if the reader pressed Run: every output that
 *                             runs on Run, or only `output` (D56); `args`, the page's
 *                             parameters (a seed, a count), go to the package (D52)
 *   el.stop()                 stops the engine now if no other playground of its scope uses
 *                             it; the next run starts it again (D65)
 *   el.mark(ranges | null, { scroll? })
 *                             marks document ranges in the editor and every output
 *                             until the next call, as hover does but kept (D52)
 *   el.insertText(text, { at? })
 *                             types into the editor as the reader would, at the end
 *                             (default) or the cursor; waits for the editor (D66)
 *   el.focus({ at? })         focuses the editor, the cursor at the start or end
 *   el.ready                  the editor is there (`playground-ready` has fired)
 *   el.diagnostics(), el.hover(position), el.inlayHints(range?)
 *                             the language server's answers, the editor shown or
 *                             not; start the server, as `activate()` does (D66)
 *
 * and, for any page (D41):
 *
 *   el.reset()                as the Reset button: the original code, outputs cleared
 *   el.shareLink()            a link to this page that pre-fills it (needs an `id`)
 *   el.declaredOutputs()      the package's outputs: id, title, triggers (once loaded)
 *   el.items(output)          what an output shows now; el.status(output) its status
 *
 * and these events, each a bubbling, composed CustomEvent:
 *
 *   playground-change   { changes, text }: a local edit
 *   playground-items    { output, items, final, trigger, code, status? }
 *   playground-state    { state, error? }
 *   playground-ready    {}: the editor is there and takes focus and text (D66)
 *   playground-diagnostics { diagnostics }: the language server's new diagnostics
 *   playground-link     { ranges, origin }: the ranges linked now, from a hovered
 *                       part of an output ("hover") or the page's marks ("mark"),
 *                       null when none (D52)
 *
 * Child templates, whose text is no part of the code (`textContent` skips it):
 *
 *   <template data-prelude>…</template>   code before the reader's, folded and shown on
 *                                         request; the editor knows what it defines (D49)
 *   <template data-setup>…</template>     the same, never shown
 *   <template data-tests>…</template>     tests run after the code, for a check output
 *   <template data-outputs>{…}</template> outputs computed at build time (`precompute`,
 *                                         D41): shown at once, inert, until a run here
 */
import { render } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, onSettled } from "solid-js";
import { applyTextChanges, type TextChange } from "../core/changes.ts";
import { dedent } from "../core/dedent.ts";
import type { Editor, HintInfo, HoverInfo, Keymap } from "../core/editor.ts";
import type { Token } from "../core/highlight.ts";
import { graphDataSvg } from "../core/graph.ts";
import { type Language, type Registry, registry as registryAt } from "../core/registry.ts";
import { browserStorage, webStorage } from "../core/storage.ts";
import { applyItems } from "../core/items.ts";
import {
  checkItem,
  type Diagnostic,
  type Item,
  type KindData,
  type OutputDecl,
  type Position,
  type Range,
} from "../protocol/index.ts";
import type {
  ItemsEvent,
  OutputStatus,
  Playground as PlaygroundState,
} from "../solid/create-playground.ts";
import css from "../solid/playground.css?raw";
import { Playground } from "../solid/Playground.tsx";
import { PlaygroundOutput } from "../solid/PlaygroundOutput.tsx";
import { ItemView, type Linker } from "../solid/items.tsx";

export { itemsToMarkdown } from "../core/markdown.ts";

/**
 * Code highlighted as the editor highlights it, for a static block (D65):
 * HTML whose spans carry the `pg-t-*` classes, which `playground.css` (beside
 * this module) colours with the same tokens inside an element of class
 * `pg-code` (or `pg`). Loads the package's manifest and
 * grammar only, never an engine (D5). `highlightRanges` gives the same as ranges.
 */
export async function highlight(
  language: string,
  code: string,
  options: { base?: string } = {},
): Promise<string> {
  const l = await registryAt(options.base ?? "/playgrounds/").language(language);
  return l.highlighter.toHtml(l.grammar, code);
}

/**
 * The same highlighting as ranges (D66): `{ from, to, classes }` with
 * offsets into `code` and the `pg-t-*` classes, for a page whose own editor
 * marks the text (a CodeMirror of its own). Plain text has no range.
 */
export async function highlightRanges(
  language: string,
  code: string,
  options: { base?: string } = {},
): Promise<Token[]> {
  const l = await registryAt(options.base ?? "/playgrounds/").language(language);
  return l.highlighter.tokenize(l.grammar, code).filter((t) => t.classes !== "" && t.to > t.from);
}

export type { Diagnostic, HintInfo, HoverInfo, Position, Token };

/** Each connected playground's state and registry, for its output panes. */
const live = new WeakMap<CodePlayground, { playground: PlaygroundState; registry: Registry }>();
/** Every connected pane: told when a playground comes or goes. */
const panes = new Set<{ bind(): void }>();

/**
 * The connected playground `id` names, in the pane's document or shadow root.
 * None while the pane is detached: removed with its playground in one subtree,
 * it is told before its own disconnect, and its root is then that subtree's top.
 */
function playgroundFor(
  pane: HTMLElement,
  id: string | null,
): { playground: PlaygroundState; registry: Registry } | undefined {
  const root = pane.getRootNode();
  if (!id || !(root instanceof Document || root instanceof ShadowRoot)) return undefined;
  const target = root.getElementById(id);
  return target instanceof CodePlayground ? live.get(target) : undefined;
}

/** `outputs`' value as `<Playground>` takes it. */
function outputsOf(value: string | null): "tabs" | "none" | string[] {
  const words = (value ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || (words.length === 1 && words[0] === "tabs")) return "tabs";
  if (words.length === 1 && words[0] === "none") return "none";
  return words;
}

export type { TextChange };

/** `playground-change`'s detail: a local transaction's changes, against the text before it. */
export interface ChangeDetail {
  changes: TextChange[];
  text: string;
}

/** A graph item carries `svg`, the graph as drawn, standalone, in `currentColor`. */
export type ItemWithSvg = Item & { svg?: string };

/** `playground-items`' detail. */
export interface ItemsDetail extends Omit<ItemsEvent, "items"> {
  items: ItemWithSvg[];
}

/** `playground-link`'s detail: the ranges linked now, null when none (D52). */
export interface LinkDetail {
  ranges: Range[] | null;
  origin: "hover" | "mark";
}

/** `playground-diagnostics`' detail: the server's diagnostics now, in document positions (D66). */
export interface DiagnosticsDetail {
  diagnostics: Diagnostic[];
}

/** `playground-state`'s detail: the language's engine, as this playground sees it. */
export interface StateDetail {
  state: "idle" | "loading" | "ready" | "failed";
  error?: string;
}

const GRAPH = "application/vnd.playground.graph+json";

/** The items, a graph item with its standalone SVG added. */
async function withSvg(items: readonly Item[]): Promise<ItemWithSvg[]> {
  return Promise.all(
    items.map(async (item): Promise<ItemWithSvg> => {
      if (item.kind !== GRAPH || item.op === "clear") return item;
      const svg = await graphDataSvg(item.data as KindData<typeof GRAPH>).catch(() => undefined);
      return svg === undefined ? item : { ...item, svg };
    }),
  );
}


let sheet: CSSStyleSheet | undefined;
function stylesheet(): CSSStyleSheet {
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
  }
  return sheet;
}

export class CodePlayground extends HTMLElement {
  #dispose: (() => void) | undefined;
  readonly #keymap = createSignal<Keymap>("default");
  /** The code set as a property (or changed remotely) before the playground exists. */
  #code: string | undefined;
  #playground: PlaygroundState | undefined;
  #seeds: [string, readonly unknown[]][] = [];
  /** The marks the page set before the playground settled: the last call (D52). */
  #marks: { ranges: readonly Range[] | null; options: { scroll?: boolean } } | undefined;
  #waiting: ((p: PlaygroundState) => void)[] = [];
  /** `playground-items` events go out in order, each after its graphs are drawn. */
  #events: Promise<void> = Promise.resolve();
  #ready = false;

  /** The editor is there and can take focus and text (after `playground-ready`). */
  get ready(): boolean {
    return this.#ready;
  }

  async #editor(): Promise<Editor> {
    const playground =
      this.#playground ?? (await new Promise<PlaygroundState>((r) => this.#waiting.push(r)));
    return playground.editor();
  }

  /** The editor, connected to the language server: starts it, as `activate()` does. */
  async #analysed(): Promise<Editor> {
    const editor = await this.#editor();
    await this.activate();
    return editor;
  }

  /** The code: the editor's text once connected. */
  get code(): string {
    return this.#playground?.text() ?? this.#code ?? dedent(this.textContent ?? "");
  }

  set code(value: string) {
    if (this.#playground) this.#playground.setCode(String(value));
    else this.#code = String(value);
  }

  /** Applies another writer's changes, against the current text; no `playground-change`. */
  applyChanges(changes: readonly TextChange[]): void {
    if (this.#playground) this.#playground.applyChanges(changes);
    else this.#code = applyTextChanges(this.code, changes);
  }

  /**
   * Shows stored items for an output in place of what it shows, without an
   * event. Queued until the package's manifest is loaded; an output it does
   * not declare is ignored. Items with a `ref` or buttons stay inert until a
   * run here replaces them.
   */
  seed(output: string, items: readonly unknown[]): void {
    if (this.#playground) this.#playground.seed(output, items);
    else this.#seeds.push([output, items]);
  }

  /**
   * Starts the language's engine and connects this editor to its language
   * server, running no output: resolves once both are done. Called before
   * the element connects, it waits for that. For a reader's action only (D5,
   * D54).
   */
  async activate(): Promise<void> {
    const playground =
      this.#playground ?? (await new Promise<PlaygroundState>((r) => this.#waiting.push(r)));
    await playground.activate();
  }

  /**
   * Runs as the reader's Run would: every output that runs on Run, or only
   * `output` if given (D56). Resolves when they end, after their final
   * `playground-items` events.
   */
  async run(output?: string, args?: unknown): Promise<void> {
    const playground =
      this.#playground ?? (await new Promise<PlaygroundState>((r) => this.#waiting.push(r)));
    if (output === undefined) await playground.runAll("user", args);
    else await playground.run(output, undefined, "user", args);
    await this.#events;
  }

  /**
   * Marks document ranges (positions in the document the package sees, as
   * items' `source` gives them) in the editor and every output, until the
   * next call; null clears them. With `scroll`, the editor scrolls the first
   * into view without taking focus (D52).
   */
  mark(ranges: readonly Range[] | null, options: { scroll?: boolean } = {}): void {
    // Settled: `live` holds it. Before, the last call waits.
    if (this.#playground && live.has(this)) this.#playground.mark(ranges, options);
    else this.#marks = { ranges, options };
  }

  /**
   * Types `text` into the editor as the reader would (D66): at the end of the
   * code (default) or at the cursor, one undo entry, a `playground-change`
   * event, and with `start="edit"` the language server starts. Waits for the
   * editor; false if it is read-only.
   */
  async insertText(text: string, options: { at?: "end" | "cursor" } = {}): Promise<boolean> {
    return (await this.#editor()).insert(String(text), options.at ?? "end");
  }

  /**
   * Focuses the editor, its cursor moved to the start or end of the code if
   * `at` says; waits for the editor (D66).
   */
  override focus(options: FocusOptions & { at?: "start" | "end" } = {}): Promise<void> {
    return this.#editor().then((editor) => editor.focus(options.at));
  }

  /**
   * The language server's diagnostics for the code, as it gave them last, in
   * document positions; `playground-diagnostics` brings each new set. Starts
   * the language server, as `activate()` does: for a reader's action only
   * (D66). Works with the editor hidden (`chrome="none"`, not displayed).
   */
  async diagnostics(): Promise<Diagnostic[]> {
    return (await this.#analysed()).diagnostics();
  }

  /** The language server's hover at a document position, null if it says nothing (D66). */
  async hover(position: Position): Promise<HoverInfo | null> {
    return (await this.#analysed()).hover(position);
  }

  /** The language server's inlay hints over a document range, all of the code by default (D66). */
  async inlayHints(range?: Range): Promise<HintInfo[]> {
    return (await this.#analysed()).inlayHints(range);
  }

  /**
   * Stops this playground's engine now, if no other playground of its scope
   * uses it; it starts again on the next run or `activate()` (D65).
   */
  stop(): void {
    this.#playground?.stop();
  }

  /** As the Reset button: the original code, the stored edits forgotten, the outputs cleared. */
  async reset(): Promise<void> {
    await this.#playground?.reset();
  }

  /** A link to this page that pre-fills this playground with its code; needs an `id`. */
  async shareLink(): Promise<string | undefined> {
    return this.#playground?.shareLink();
  }

  /** The outputs the package declares (none until its manifest is loaded). */
  declaredOutputs(): OutputDecl[] {
    return [...(this.#playground?.outputs() ?? [])];
  }

  /** The items an output shows now (a copy of the list). */
  items(output: string): Item[] {
    return [...(this.#playground?.items(output) ?? [])];
  }

  /** An output's status: `idle` before anything ran. */
  status(output: string): OutputStatus {
    return this.#playground?.status(output) ?? "idle";
  }

  #fire(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  /**
   * Called as `<Playground>` makes its state, in its body. Seeds and runs
   * write later, after their awaits; marks write at once, so they and the
   * panes' renders wait until the playground settles.
   */
  #created(playground: PlaygroundState, registry: Registry): void {
    this.#playground = playground;
    for (const [output, items] of this.#seeds) playground.seed(output, items);
    this.#seeds = [];
    for (const resolve of this.#waiting) resolve(playground);
    this.#waiting = [];
    const state = createMemo(
      (): StateDetail => {
        const failure = playground.failure();
        const engine = playground.state();
        return failure !== undefined
          ? { state: "failed", error: failure }
          : engine.kind === "failed"
            ? { state: "failed", error: engine.reason }
            : { state: engine.kind === "restarting" || engine.kind === "starting" ? "loading" : engine.kind };
      },
      { equals: (a, b) => a.state === b.state && a.error === b.error },
    );
    createEffect(state, (detail) => this.#fire("playground-state", detail));
    // The ranges linked now, for page chrome outside the outputs (D52).
    const linkEvent = (origin: "hover" | "mark", ranges: readonly Range[]) =>
      this.#fire("playground-link", {
        ranges: ranges.length > 0 ? [...ranges] : null,
        origin,
      } satisfies LinkDetail);
    createEffect(playground.linked, (ranges) => linkEvent("hover", ranges), { defer: true });
    createEffect(playground.marked, (ranges) => linkEvent("mark", ranges), { defer: true });
    void playground.editor().then((editor) => {
      if (this.#playground !== playground) return;
      this.#ready = true;
      this.#fire("playground-ready", {});
      editor.onDiagnostics((diagnostics) => {
        if (this.#playground === playground)
          this.#fire("playground-diagnostics", { diagnostics } satisfies DiagnosticsDetail);
      });
    });
    onSettled(() => {
      live.set(this, { playground, registry });
      for (const pane of panes) pane.bind();
      if (this.#marks) {
        playground.mark(this.#marks.ranges, this.#marks.options);
        this.#marks = undefined;
      }
    });
  }

  readonly #outputs = createSignal<"tabs" | "none" | string[]>("tabs");

  readonly #chrome = createSignal<"full" | "none">("full");

  static readonly observedAttributes = ["keymap", "outputs", "chrome"];

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    if (name === "keymap") this.#keymap[1](value === "vim" ? "vim" : "default");
    if (name === "outputs") this.#outputs[1](outputsOf(value));
    if (name === "chrome") this.#chrome[1](value === "none" ? "none" : "full");
  }

  connectedCallback(): void {
    if (this.#dispose) return;
    const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [stylesheet()];
    const mount = document.createElement("div");
    root.replaceChildren(mount);
    // Outputs computed at build time (D41), shown before host seeds, which may replace them.
    const stored = this.querySelector(":scope > template[data-outputs]");
    if (stored instanceof HTMLTemplateElement) {
      try {
        const outputs: unknown = JSON.parse(stored.content.textContent ?? "");
        if (outputs && typeof outputs === "object" && !Array.isArray(outputs))
          this.#seeds.unshift(
            ...Object.entries(outputs).flatMap(([output, items]): [string, unknown[]][] =>
              Array.isArray(items) ? [[output, items]] : [],
            ),
          );
      } catch {
        // Not JSON: no stored outputs.
      }
    }
    const authoritative = this.#code !== undefined;
    const code = this.#code ?? dedent(this.textContent ?? "");
    // Code before the reader's (D49): a template's text is no part of `textContent`.
    const part = (role: string) => {
      const template = this.querySelector(`:scope > template[data-${role}]`);
      return template instanceof HTMLTemplateElement
        ? dedent(template.content.textContent ?? "") || undefined
        : undefined;
    };
    const prelude = part("prelude");
    const setup = part("setup");
    const tests = part("tests");
    const language = this.getAttribute("language") ?? "";
    const registry = registryAt(
      this.getAttribute("base") ?? "/playgrounds/",
      this.getAttribute("scope") ?? "",
    );
    const label = this.getAttribute("label") ?? undefined;
    const start = this.getAttribute("start");
    const readOnly = this.hasAttribute("readonly");
    const id = this.id || undefined;
    const kept = this.getAttribute("storage");
    const storage =
      !id ? undefined : kept === "browser" ? browserStorage() : kept === "local" ? webStorage() : undefined;
    this.#dispose = render(
      () => (
        <Playground
          language={language}
          code={code}
          registry={registry}
          {...(label ? { label } : {})}
          {...(start === "edit" || start === "focus" ? { start } : {})}
          readOnly={readOnly}
          keymap={this.#keymap[0]()}
          outputs={this.#outputs[0]()}
          chrome={this.#chrome[0]()}
          {...(storage && id ? { storage, storageKey: `${location.pathname}#${id}` } : {})}
          {...(id ? { shareId: id } : {})}
          authoritative={authoritative}
          {...(prelude ? { prelude } : {})}
          {...(setup ? { setup } : {})}
          {...(tests ? { context: [{ name: "tests", text: tests, role: "tests" as const }] } : {})}
          onCreate={(p) => this.#created(p, registry)}
          onChange={(changes, text) =>
            this.#fire("playground-change", { changes, text } satisfies ChangeDetail)
          }
          onItems={(event) => {
            const ready = withSvg(event.items);
            this.#events = this.#events.then(async () => {
              this.#fire("playground-items", {
                ...event,
                items: await ready,
              } satisfies ItemsDetail);
            });
          }}
        />
      ),
      mount,
    );
  }

  disconnectedCallback(): void {
    // Code set by the host stays the host's: a reconnect starts from the text as it is.
    if (this.#code !== undefined && this.#playground) this.#code = this.#playground.text();
    this.#playground = undefined;
    this.#ready = false;
    live.delete(this);
    for (const pane of panes) pane.bind();
    this.#dispose?.();
    this.#dispose = undefined;
    this.shadowRoot?.replaceChildren();
  }
}

/**
 * `<code-playground-output for="<id>" output="<output id>" [controls]>`: one
 * output of the playground with that id, in the same document or shadow
 * root (D40). It shows the output once that playground is connected, before
 * or after the pane, and empties when it goes.
 */
export class CodePlaygroundOutput extends HTMLElement {
  #dispose: (() => void) | undefined;
  #bound: PlaygroundState | undefined;

  static readonly observedAttributes = ["for", "output", "controls"];

  connectedCallback(): void {
    panes.add(this);
    this.bind();
  }

  disconnectedCallback(): void {
    panes.delete(this);
    this.#unmount();
  }

  attributeChangedCallback(): void {
    if (!this.isConnected) return;
    this.#unmount();
    this.bind();
  }

  /** Shows the output of the playground `for` names, if it is connected; else nothing. */
  bind(): void {
    const id = this.getAttribute("for");
    const output = this.getAttribute("output");
    const entry = playgroundFor(this, id);
    if (!entry || !output) {
      this.#unmount();
      return;
    }
    if (entry.playground === this.#bound) return;
    this.#unmount();
    this.#bound = entry.playground;
    const shadow = this.shadowRoot ?? this.attachShadow({ mode: "open" });
    shadow.adoptedStyleSheets = [stylesheet()];
    const mount = document.createElement("div");
    shadow.replaceChildren(mount);
    const { playground, registry } = entry;
    this.dataset["output"] = output;
    this.#dispose = render(() => {
      createEffect(
        () => playground.status(output),
        (status) => {
          this.dataset["status"] = status;
          return () => delete this.dataset["status"];
        },
      );
      return (
        <div class="pg pg-pane">
          <PlaygroundOutput
            playground={playground}
            output={output}
            registry={registry}
            controls={this.hasAttribute("controls")}
          />
        </div>
      );
    }, mount);
  }

  #unmount(): void {
    this.#dispose?.();
    this.#dispose = undefined;
    this.#bound = undefined;
    this.shadowRoot?.replaceChildren();
  }
}

/**
 * `<code-playground-items [for="<id>" output="<output id>"] [language] [base]
 * [scope]>`: a list of items a page holds, drawn as an output pane draws
 * them (D65), for a page that keeps outputs itself (a chat's tabs). Set them
 * with the `items` property, as `playground-items` gives them; each is checked
 * as `seed` checks, and an invalid one is dropped. With `for` and `output`,
 * their buttons act through that playground (its `playground-items` events
 * then bring the new items) and their parts link to its editor; without, the
 * buttons are off. `language` (and `base`, `scope`) names the package whose
 * renderers draw its own kinds, when there is no playground to take it from.
 */
export class CodePlaygroundItems extends HTMLElement {
  readonly #items = createSignal<Item[]>([]);
  readonly #bound = createSignal<{ playground: PlaygroundState; registry: Registry }>();
  #dispose: (() => void) | undefined;

  static readonly observedAttributes = ["for", "output", "language", "base", "scope"];

  /** The items drawn now (a copy). */
  get items(): Item[] {
    return [...this.#items[0]()];
  }

  set items(value: readonly unknown[]) {
    const checked = (Array.isArray(value) ? value : []).flatMap((v: unknown) => {
      if (v === null || typeof v !== "object") return [];
      // `svg` is what `playground-items` adds to a graph item; the item is the rest.
      const { svg: _svg, ...rest } = v as Record<string, unknown>;
      const item = checkItem(rest);
      return typeof item === "string" ? [] : [item];
    });
    this.#items[1](applyItems([], checked));
  }

  connectedCallback(): void {
    panes.add(this);
    this.bind();
    if (this.#dispose) return;
    const shadow = this.shadowRoot ?? this.attachShadow({ mode: "open" });
    shadow.adoptedStyleSheets = [stylesheet()];
    const mount = document.createElement("div");
    shadow.replaceChildren(mount);
    const fallback = () =>
      registryAt(this.getAttribute("base") ?? "/playgrounds/", this.getAttribute("scope") ?? "");
    const [language, setLanguage] = createSignal<Language>();
    const name = this.getAttribute("language");
    if (name)
      void fallback()
        .language(name)
        .then((l) => setLanguage(() => l))
        .catch(() => {});
    this.#dispose = render(() => {
      const bound = this.#bound[0];
      const output = () => this.getAttribute("output") ?? "";
      const linker = (): Linker | undefined => {
        const b = bound();
        if (!b) return undefined;
        const pg = b.playground;
        return {
          show: (ranges, scroll) => pg.link(ranges, scroll),
          hovered: () => pg.hovered(),
          lineOffset: () => pg.lineOffset(),
          linked: () => pg.linked(),
          marked: () => pg.marked(),
        };
      };
      return (
        <div class="pg pg-items" part="items">
          <For each={this.#items[0]()}>
            {(item) => (
              <ItemView
                item={item}
                registry={bound()?.registry ?? fallback()}
                language={bound()?.playground.language() ?? language()}
                linker={linker()}
                {...(bound() && output()
                  ? {
                      onAction: (action: string, args?: unknown) =>
                        void bound()?.playground.act(output(), item, action, args),
                    }
                  : {})}
              />
            )}
          </For>
        </div>
      );
    }, mount);
  }

  disconnectedCallback(): void {
    panes.delete(this);
    this.#dispose?.();
    this.#dispose = undefined;
    this.shadowRoot?.replaceChildren();
  }

  attributeChangedCallback(name: string): void {
    if (!this.isConnected) return;
    if (name === "for" || name === "output") this.bind();
    else {
      // The package for renderers changed: draw again.
      this.disconnectedCallback();
      this.connectedCallback();
    }
  }

  /** Takes the playground `for` names, if it is connected; else none. */
  bind(): void {
    const id = this.getAttribute("for");
    const entry = playgroundFor(this, id);
    this.#bound[1](() => entry);
  }
}

if (!customElements.get("code-playground"))
  customElements.define("code-playground", CodePlayground);
if (!customElements.get("code-playground-output"))
  customElements.define("code-playground-output", CodePlaygroundOutput);
if (!customElements.get("code-playground-items"))
  customElements.define("code-playground-items", CodePlaygroundItems);
