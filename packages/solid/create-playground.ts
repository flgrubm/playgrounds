/**
 * A playground's state as Solid signals, with no UI (docs/plan.md D10): for
 * a site that builds its own. `<Playground>` is built on it.
 *
 * Nothing large loads until `activate` or `run`: the manifest and the
 * grammar only, for highlighting and the button's download size. All
 * playgrounds of a language on a page share its engine (`Registry`); when
 * one activates it, the others' editors connect to its language server too.
 */
import type { LSPClient } from "@codemirror/lsp-client";
import type { Text } from "@codemirror/state";
import { createResource, createSignal, onCleanup, type Resource } from "solid-js";
import { isServer } from "solid-js/web";
import { createEditor, type Editor, type Keymap } from "../core/editor.ts";
import type { EngineState } from "../core/engine.ts";
import { applyItems, releasedRefs } from "../core/items.ts";
import { flush } from "../core/flush.ts";
import { type Language, type Registry, registry as pageRegistry } from "../core/registry.ts";
import { Timeout } from "../core/rpc.ts";
import { decodeProgram, encodeProgram, type Storage } from "../core/storage.ts";
import type { ContextFile, Item, OutputDecl, Trigger } from "../protocol/index.ts";

export type OutputStatus = "idle" | "running" | "ok" | "error" | "timeout" | "failed";

export interface PlaygroundOptions {
  /** A package id or alias, as a code fence names it. */
  language: string;
  /** The code the editor starts with. */
  code: string;
  /** Hidden files for runs: a prelude, setup, or an exercise's tests. */
  context?: ContextFile[];
  /** The page's registry (default: `registry(base)`). */
  registry?: Registry;
  /** Where the playgrounds are served, when no `registry` is given (default `/playgrounds/`). */
  base?: string;
  /** Accessible name of the editor. */
  label?: string;
  readOnly?: boolean;
  /** Key bindings: CodeMirror's (default) or Vim's. `Editor.setKeymap` switches them later. */
  keymap?: Keymap;
  /**
   * Where the reader's edits are kept (D16), under `storageKey`: restored on
   * the next visit, saved a second after they stop typing. Reset forgets them.
   */
  storage?: Storage;
  storageKey?: string;
  /**
   * This playground's name in share links: a page's fragment
   * `#pg.<shareId>=<program>` pre-fills it. A shared program never runs by
   * itself (D5).
   */
  shareId?: string;
}

export interface Playground {
  language: Resource<Language>;
  /** The engine's state (idle until some playground of the language activates it). */
  state: () => EngineState;
  /** The download the Run button would start, in bytes, before activation. */
  download: () => number | undefined;
  outputs: () => OutputDecl[];
  items: (output: string) => Item[];
  status: (output: string) => OutputStatus;
  /** A failure's words, for the reader. */
  message: (output: string) => string | undefined;
  activate(): Promise<void>;
  /** Runs an output (default `run`); activates first if needed. */
  run(output?: string, trigger?: Trigger): Promise<void>;
  /** A button an item offered. */
  act(output: string, item: Item, action: string, args?: unknown): Promise<void>;
  /** Restores the original code, forgets the stored edits, and clears the outputs. */
  reset(): Promise<void>;
  /** A link to this page that pre-fills this playground with the current code (needs `shareId`). */
  shareLink(): Promise<string | undefined>;
  /** Mounts the editor into `host` (its shadow root); returns the editor. */
  attach(host: HTMLElement): Promise<Editor>;
  text(): string;
}

let next = 0;

/** The program a share link in this page's fragment holds for `shareId`, if any. */
async function shared(shareId: string | undefined, language: string): Promise<string | undefined> {
  if (!shareId || typeof location === "undefined") return undefined;
  const prefix = `pg.${shareId}=`;
  const part = location.hash
    .slice(1)
    .split("&")
    .find((p) => p.startsWith(prefix));
  const program = part ? await decodeProgram(part.slice(prefix.length)) : undefined;
  return program?.language === language ? program.files[0]?.text : undefined;
}

/** An LSP position (UTF-16 code units, as CodeMirror counts) of an offset. */
function positionOf(doc: Text, offset: number): { line: number; character: number } {
  const line = doc.lineAt(offset);
  return { line: line.number - 1, character: offset - line.from };
}

export function createPlayground(options: PlaygroundOptions): Playground {
  const reg = options.registry ?? pageRegistry(options.base);
  const id = ++next;
  // Nothing is fetched while a server renders the static shell.
  const [language] = createResource(
    () => !isServer && options.language,
    (name) => reg.language(name),
  );
  const [state, setState] = createSignal<EngineState>({ kind: "idle" });
  const [items, setItems] = createSignal<Record<string, Item[]>>({});
  const [status, setStatus] = createSignal<Record<string, OutputStatus>>({});
  const [messages, setMessages] = createSignal<Record<string, string>>({});
  let editor: Editor | undefined;
  let client: LSPClient | undefined;
  let text = options.code;
  let changeTimer: ReturnType<typeof setTimeout> | undefined;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  /** The reader's stored edits, if any. */
  const stored = async (): Promise<string | undefined> => {
    if (!options.storage || !options.storageKey) return undefined;
    const program = await options.storage.load(options.storageKey).catch(() => undefined);
    return program?.language === options.language ? program.files[0]?.text : undefined;
  };
  const controllers = new Map<string, AbortController>();

  const uri = () => {
    const l = language();
    return `playground:///${id}/main${l?.manifest.extensions[0] ?? ""}`;
  };

  const setOne = <T>(
    set: (f: (r: Record<string, T>) => Record<string, T>) => void,
    key: string,
    value: T,
  ) => set((r) => ({ ...r, [key]: value }));

  /** Connects the editor to the language server, once the engine runs. */
  const connect = async (l: Language) => {
    if (client || !editor) return;
    client = await l.client();
    editor.setLanguageServer(client.plugin(uri(), l.manifest.id));
  };

  const track = (l: Language) => {
    setState(l.engine.state);
    const off = l.engine.onState((s) => {
      setState(s);
      if (s.kind === "ready") void connect(l);
    });
    onCleanup(off);
  };

  const ready = async (): Promise<Language> => {
    const l = await reg.language(options.language);
    await l.engine.activate();
    await connect(l);
    return l;
  };

  const show = (output: string, next: Item[], replace: boolean) => {
    const l = language();
    setItems((all) => {
      const before = all[output] ?? [];
      const after = replace ? next : applyItems(before, next);
      l?.engine.release(releasedRefs(before, after));
      return { ...all, [output]: after };
    });
  };

  const produce = async (
    output: string,
    trigger: Trigger,
    run: (l: Language, signal: AbortSignal) => Promise<{ status: "ok" | "error"; items?: Item[] }>,
  ) => {
    controllers.get(output)?.abort();
    const controller = new AbortController();
    controllers.set(output, controller);
    setOne(setStatus, output, "running");
    setOne(setMessages, output, "");
    try {
      const l = await ready();
      if (client) await flush(client);
      if (trigger !== "change") show(output, [], true);
      const streamed: Item[] = [];
      const result = await run(l, controller.signal);
      if (controller.signal.aborted) return;
      if (trigger === "change") show(output, [...streamed, ...(result.items ?? [])], true);
      else show(output, result.items ?? [], false);
      setOne(setStatus, output, result.status);
    } catch (error) {
      if (controller.signal.aborted) return;
      setOne(setStatus, output, error instanceof Timeout ? "timeout" : "failed");
      setOne(setMessages, output, error instanceof Error ? error.message : String(error));
    }
  };

  const playground: Playground = {
    language,
    state,
    download: () => {
      const l = language();
      return l && state().kind === "idle" ? l.engine.download.bytes : undefined;
    },
    outputs: () => language()?.manifest.outputs ?? [],
    items: (output) => items()[output] ?? [],
    status: (output) => status()[output] ?? "idle",
    message: (output) => messages()[output] || undefined,
    activate: async () => {
      await ready();
    },
    run: (output = "run", trigger = "run") =>
      produce(output, trigger, (l, signal) => {
        const decl = l.manifest.outputs.find((o) => o.id === output);
        const selection = editor?.view.state.selection.main;
        const range =
          decl?.needs && editor && selection
            ? {
                start: positionOf(editor.view.state.doc, selection.from),
                end: positionOf(editor.view.state.doc, selection.to),
              }
            : undefined;
        return l.engine.produce(
          {
            output,
            textDocument: { uri: uri() },
            trigger,
            ...(range ? { range } : {}),
            ...(options.context ? { context: options.context } : {}),
          },
          (streamed) => show(output, streamed, false),
          signal,
        );
      }),
    act: (output, item, action, args) =>
      produce(output, "demand", (l, signal) =>
        l.engine.action(
          {
            output,
            textDocument: { uri: uri() },
            item: item.id ?? "",
            action,
            ...(args === undefined ? {} : { args }),
          },
          (streamed) => show(output, streamed, false),
          signal,
        ),
      ),
    reset: async () => {
      const l = language();
      if (l && l.engine.state.kind === "ready") await l.engine.reset();
      setItems({});
      setStatus({});
      if (editor && editor.text() !== options.code)
        editor.view.dispatch({
          changes: { from: 0, to: editor.view.state.doc.length, insert: options.code },
        });
      if (options.storage && options.storageKey) await options.storage.delete(options.storageKey);
    },
    shareLink: async () => {
      if (!options.shareId) return undefined;
      const encoded = await encodeProgram({
        language: options.language,
        files: [{ name: "main", text: playground.text() }],
      });
      const url = new URL(location.href);
      url.hash = `pg.${options.shareId}=${encoded}`;
      return url.href;
    },
    attach: async (host) => {
      const l = await reg.language(options.language);
      track(l);
      const initial =
        (await shared(options.shareId, options.language)) ?? (await stored()) ?? options.code;
      editor = createEditor({
        host,
        doc: initial,
        highlighter: l.highlighter,
        language: l.grammar,
        readOnly: options.readOnly ?? false,
        ...(options.keymap ? { keymap: options.keymap } : {}),
        label: options.label ?? `${l.manifest.name} code`,
        ...(l.manifest.editor?.indentUnit ? { indent: l.manifest.editor.indentUnit } : {}),
        ...(l.manifest.editor?.wordChars ? { wordChars: l.manifest.editor.wordChars } : {}),
        onRun: () => void playground.run(),
        onChange: (t) => {
          text = t;
          if (options.storage && options.storageKey) {
            clearTimeout(saveTimer);
            const { storage, storageKey } = options;
            saveTimer = setTimeout(() => {
              void storage
                .save(storageKey, {
                  language: options.language,
                  files: [{ name: "main", text: t }],
                })
                .catch(() => {});
            }, 1000);
          }
          if (l.engine.state.kind !== "ready") return;
          clearTimeout(changeTimer);
          changeTimer = setTimeout(() => {
            for (const o of l.manifest.outputs)
              if (o.triggers.includes("change")) void playground.run(o.id, "change");
          }, 500);
        },
      });
      onCleanup(() => {
        clearTimeout(changeTimer);
        clearTimeout(saveTimer);
        editor?.destroy();
      });
      if (l.engine.state.kind === "ready") await connect(l);
      return editor;
    },
    text: () => editor?.text() ?? text,
  };
  return playground;
}
