/**
 * A playground's state as Solid signals, with no UI (docs/plan.md D10): for
 * a site that builds its own. `<Playground>` is built on it.
 *
 * Nothing large loads until `activate` or `run`: the manifest and the
 * grammar only, for highlighting and the button's download size. All
 * playgrounds of a language on a page share its engine (`Registry`); when
 * one activates it, the others' editors connect to its language server too.
 *
 * For a host that keeps the code and outputs in a shared document (D38):
 * `onChange` reports the reader's edits, `applyChanges` and `setCode` take
 * other writers' as remote changes, `onItems` reports each output's items,
 * and `seed` shows stored ones.
 *
 * The state is signals that the registry's and the engine's callbacks write,
 * so a page's own calls (`items`, `outputs`, `status`) read it at any time;
 * an async memo would throw while pending outside a tracking scope (Solid 2,
 * D55). The options are read once, when the playground is made.
 */
import type { LSPClient } from "@codemirror/lsp-client";
import { createSignal, getOwner, onCleanup } from "solid-js";
import { isServer } from "@solidjs/web";
import { applyTextChanges, diffText, type TextChange } from "../core/changes.ts";
import {
  createEditor,
  type Editor,
  type Keymap,
  type Position,
  positionAt,
  type Range,
} from "../core/editor.ts";
import type { EngineState } from "../core/engine.ts";
import { applyItems, releasedRefs } from "../core/items.ts";
import { flush } from "../core/flush.ts";
import { type Language, type Registry, registry as pageRegistry } from "../core/registry.ts";
import { Timeout } from "../core/rpc.ts";
import { decodeProgram, encodeProgram, type Storage } from "../core/storage.ts";
import {
  type ContextFile,
  checkItem,
  type Item,
  type OutputDecl,
  type Trigger,
} from "../protocol/index.ts";

export type OutputStatus = "idle" | "running" | "ok" | "error" | "timeout" | "failed";

/** Who started a run: the reader (Run, a demand output, an item's button) or a change. */
export type Origin = "user" | "auto";

/** An output's items while a run streams, and once more when it ends. */
export interface ItemsEvent {
  output: string;
  /** Every item the output shows now, its ops applied: a snapshot. */
  items: Item[];
  /** The run ended: this is what it left. */
  final: boolean;
  trigger: Origin;
  /** The text the run used. */
  code: string;
  /** How the run ended, on the final event. */
  status?: Exclude<OutputStatus, "idle" | "running">;
}

export interface PlaygroundOptions {
  /** A package id or alias, as a code fence names it. */
  language: string;
  /** The code the editor starts with. */
  code: string;
  /** Hidden files for runs: a prelude, setup, or an exercise's tests. */
  context?: ContextFile[];
  /** The page's registry (default: `registry(base, scope)`). */
  registry?: Registry;
  /** Where the playgrounds are served, when no `registry` is given (default `/playgrounds/`). */
  base?: string;
  /**
   * Playgrounds share their language's engine only within a scope (D63): one
   * engine runs the code of all of them, so playgrounds whose authors do not
   * trust each other need different scopes. Ignored with `registry`.
   */
  scope?: string;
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
  /**
   * The code is the host's, from a shared document: a share link or stored
   * edits never replace it.
   */
  authoritative?: boolean;
  /**
   * Code before the reader's that the package sees, so the editor knows what
   * it defines (D49): the prelude folded and shown on request, the setup
   * never shown. Neither is part of the code a page reads, stores or shares.
   */
  prelude?: string;
  setup?: string;
  /**
   * What starts the language's engine besides Run (D61): `run` (the default),
   * the reader's first `edit`, or the editor taking `focus`. Each is the
   * reader's action (D5); the page chooses.
   */
  start?: "run" | "edit" | "focus";
  /** Each local change to the text (the reader's typing, Reset), not a remote one. */
  onChange?: (changes: TextChange[], text: string) => void;
  /** Each output's items while a run streams, and once more when it ends. */
  onItems?: (event: ItemsEvent) => void;
}

export interface Playground {
  /** The package, once its manifest and grammar are loaded. */
  language: () => Language | undefined;
  /** Why the package could not be loaded, if it could not. */
  failure: () => string | undefined;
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
  /**
   * Runs an output (default `run`); activates first if needed. The trigger
   * defaults to the output's own: `run` if Run produces it, else `demand`,
   * else `change`. `origin` defaults to "auto" for a `change` trigger given
   * here, else "user". `args`, the page's parameters (a seed, a count), go
   * to the package as given (D52).
   */
  run(output?: string, trigger?: Trigger, origin?: Origin, args?: unknown): Promise<void>;
  /**
   * What the Run button does (D56): every output that runs on Run, in the
   * manifest's order, one after another; activates first. A later call
   * supersedes it. `args` go to each. A package with no such output (one
   * that only checks) is activated. It waits for the manifest, so a press
   * replayed before it loaded is answered (D61).
   */
  runAll(origin?: Origin, args?: unknown): Promise<void>;
  /** A button an item offered. */
  act(output: string, item: Item, action: string, args?: unknown): Promise<void>;
  /**
   * Stops the language's engine now (its frame and workers end) if no other
   * playground holds it; a run or `activate` starts it again (D65).
   */
  stop(): void;
  /** Restores the original code, forgets the stored edits, and clears the outputs. */
  reset(): Promise<void>;
  /** A link to this page that pre-fills this playground with the current code (needs `shareId`). */
  shareLink(): Promise<string | undefined>;
  /** Mounts the editor into `host` (its shadow root); returns the editor. */
  attach(host: HTMLElement): Promise<Editor>;
  /** The editor, once `attach` has made it (D66). */
  editor(): Promise<Editor>;
  text(): string;
  /**
   * Applies another writer's changes, against the current text: no undo
   * entry, no `onChange`, no change-triggered output. Throws a RangeError for
   * an invalid set.
   */
  applyChanges(changes: readonly TextChange[]): void;
  /** Replaces the text, as a remote change. */
  setCode(text: string): void;
  /**
   * Shows stored items for an output, in place of what it shows: once the
   * package's manifest is loaded, and only for an output it declares. Items
   * are checked as an engine's are; an invalid one is dropped. No `onItems`.
   */
  seed(output: string, items: readonly unknown[]): void;
  /** A seeded item: its buttons are off, and its `ref` is no engine's here. */
  inert(item: Item): boolean;
  /**
   * Marks document ranges an output links to (none clears them); with
   * `scroll`, scrolls the first into view (D39).
   */
  link(ranges: readonly Range[], scroll?: boolean): void;
  /** The ranges an output links to now (what `link` set): every output marks what overlaps them (D52). */
  linked: () => readonly Range[];
  /**
   * Marks document ranges until the next call (null clears them): in the
   * editor and in every output, as hover does, but kept (D52). With
   * `scroll`, the editor scrolls the first into view, without taking focus.
   */
  mark(ranges: readonly Range[] | null, options?: { scroll?: boolean }): void;
  marked: () => readonly Range[];
  /** The document position under the pointer in the editor, if any. */
  hovered: () => Position | undefined;
  /** Lines of the document before the reader's code (the setup and prelude, D49). */
  lineOffset(): number;
}

let next = 0;

/**
 * Values by key (an output's items, its status) as a signal, and as they are
 * now: a write reaches the signal's readers at the next flush (Solid 2), and
 * the playground's own code reads what it just wrote.
 */
function keyed<T>() {
  let now: Record<string, T> = {};
  const [read, write] = createSignal<Record<string, T>>(now);
  return {
    /** Tracked: what the readers see. */
    read: (key: string): T | undefined => read()[key],
    /** Untracked: the last value written. */
    now: (key: string): T | undefined => now[key],
    set: (key: string, value: T) => {
      now = { ...now, [key]: value };
      write(now);
    },
    clear: () => {
      now = {};
      write(now);
    },
  };
}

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

export function createPlayground(options: PlaygroundOptions): Playground {
  const reg = options.registry ?? pageRegistry(options.base, options.scope);
  const id = ++next;
  const [language, setLanguage] = createSignal<Language>();
  const [failure, setFailure] = createSignal<string>();
  // Nothing is fetched while a server renders the static shell.
  if (!isServer)
    reg.language(options.language).then(
      (l) => setLanguage(() => l),
      (error: unknown) => setFailure(error instanceof Error ? error.message : String(error)),
    );
  const [state, setState] = createSignal<EngineState>({ kind: "idle" });
  const items = keyed<Item[]>();
  const status = keyed<OutputStatus>();
  const messages = keyed<string>();
  const [linked, setLinked] = createSignal<readonly Range[]>([]);
  const [marked, setMarked] = createSignal<readonly Range[]>([]);
  const [hovered, setHovered] = createSignal<Position | undefined>(undefined, {
    equals: (a, b) => a?.line === b?.line && a?.character === b?.character,
  });
  let editor: Editor | undefined;
  let editorMade: (e: Editor) => void = () => {};
  const made = new Promise<Editor>((resolve) => {
    editorMade = resolve;
  });
  /** The editor being made (`attach`): its plugin opens the document on the server. */
  let attaching: Promise<Editor> | undefined;
  let client: LSPClient | undefined;
  let text = options.code;
  /** The code is the host's: set by it, or changed by a remote writer before the editor. */
  let authoritative = options.authoritative ?? false;
  let changeTimer: ReturnType<typeof setTimeout> | undefined;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let offState: (() => void) | undefined;
  /** The owner is gone. `attach` finishes after awaits, where `onCleanup` has no owner. */
  let disposed = false;
  // The language is held while the playground lives; its engine stops once none hold it (D63).
  const release = !isServer && getOwner() ? reg.hold(options.language) : undefined;
  if (getOwner())
    onCleanup(() => {
      disposed = true;
      release?.();
      clearTimeout(changeTimer);
      clearTimeout(saveTimer);
      offState?.();
      editor?.destroy();
    });

  /** The reader's stored edits, if any. */
  const stored = async (): Promise<string | undefined> => {
    if (!options.storage || !options.storageKey) return undefined;
    const program = await options.storage.load(options.storageKey).catch(() => undefined);
    return program?.language === options.language ? program.files[0]?.text : undefined;
  };
  const controllers = new Map<string, AbortController>();
  /** Counts `runAll` calls: an older one stops before its next output. */
  let runs_ = 0;
  /** The run each output is showing: its origin and code, for `onItems`. */
  const runs = new Map<string, { origin: Origin; code: string }>();
  const seeded = new WeakSet<Item>();

  const uri = (l: Language) => `playground:///${id}/main${l.manifest.extensions[0] ?? ""}`;

  /** Connects the editor to the language server, once the engine runs. */
  const connect = async (l: Language) => {
    if (client || !editor) return;
    client = await l.client();
    editor.setLanguageServer(client.plugin(uri(l), l.manifest.languageId ?? l.manifest.id));
  };

  const track = (l: Language) => {
    setState(l.engine.state);
    offState = l.engine.onState((s) => {
      setState(s);
      if (s.kind === "ready") void connect(l);
    });
  };

  const ready = async (): Promise<Language> => {
    const l = await reg.language(options.language);
    await l.engine.activate();
    // A run before the editor exists (Run pressed while stored edits load)
    // would reach a server that has no document: wait for it.
    await attaching?.catch(() => {});
    await connect(l);
    return l;
  };

  const emit = (output: string, final: boolean, status?: ItemsEvent["status"]) => {
    const run = runs.get(output);
    if (!run || !options.onItems) return;
    options.onItems({
      output,
      items: items.now(output) ?? [],
      final,
      trigger: run.origin,
      code: run.code,
      ...(status ? { status } : {}),
    });
  };

  /** Shows items for an output; `emit` reports them to `onItems` as a run's. */
  const show = (l: Language, output: string, next: Item[], replace: boolean, report = true) => {
    const before = items.now(output) ?? [];
    const after = replace ? next : applyItems(before, next);
    // A seeded item's ref is another engine's: nothing here to release.
    l.engine.release(
      releasedRefs(
        before.filter((i) => !seeded.has(i)),
        after,
      ),
    );
    items.set(output, after);
    if (report) emit(output, false);
  };

  /** The trigger an output runs by when the reader asks for it. */
  const ownTrigger = (l: Language, output: string): Trigger => {
    const triggers = l.manifest.outputs.find((o) => o.id === output)?.triggers ?? [];
    return triggers.includes("run") ? "run" : triggers.includes("demand") ? "demand" : "change";
  };

  const produce = async (
    output: string,
    wanted: Trigger | undefined,
    origin: Origin | undefined,
    run: (
      l: Language,
      trigger: Trigger,
      signal: AbortSignal,
    ) => Promise<{ status: "ok" | "error"; items?: Item[] }>,
    /**
     * A run starts the output afresh; an item's button changes the items
     * shown, whose refs (the sessions it acts on) must outlive the request.
     */
    fresh = true,
  ) => {
    controllers.get(output)?.abort();
    const controller = new AbortController();
    controllers.set(output, controller);
    runs.delete(output);
    status.set(output, "running");
    messages.set(output, "");
    const end = (status: NonNullable<ItemsEvent["status"]>) => {
      if (!runs.has(output))
        runs.set(output, {
          origin: origin ?? (wanted === "change" ? "auto" : "user"),
          code: playground.text(),
        });
      emit(output, true, status);
      runs.delete(output);
    };
    try {
      const l = await ready();
      const trigger = wanted ?? ownTrigger(l, output);
      if (client) await flush(client);
      if (controller.signal.aborted) return;
      runs.set(output, {
        origin: origin ?? (wanted === "change" ? "auto" : "user"),
        code: playground.text(),
      });
      if (fresh && trigger !== "change") show(l, output, [], true);
      const result = await run(l, trigger, controller.signal);
      if (controller.signal.aborted) return;
      if (trigger === "change") show(l, output, result.items ?? [], true, false);
      else show(l, output, result.items ?? [], false, false);
      status.set(output, result.status);
      end(result.status);
    } catch (error) {
      if (controller.signal.aborted) return;
      const ended = error instanceof Timeout ? "timeout" : "failed";
      status.set(output, ended);
      messages.set(output, error instanceof Error ? error.message : String(error));
      end(ended);
    }
  };

  /** Makes the editor in `host`, from the shared, stored or given code. */
  const mount = async (host: HTMLElement): Promise<Editor> => {
    const l = await reg.language(options.language);
    track(l);
    const fromLink = await shared(options.shareId, options.language);
    const fromStorage = await stored();
    const initial = authoritative ? text : (fromLink ?? fromStorage ?? text);
    editor = createEditor({
      host,
      doc: initial,
      ...(options.prelude || options.setup
        ? {
            prefix: {
              ...(options.setup ? { setup: options.setup } : {}),
              ...(options.prelude ? { prelude: options.prelude } : {}),
              // The manifest's `document.terminator` closes each hidden part (D67).
              ...(l.manifest.document?.terminator
                ? { terminator: l.manifest.document.terminator }
                : {}),
            },
          }
        : {}),
      highlighter: l.highlighter,
      language: l.grammar,
      readOnly: options.readOnly ?? false,
      ...(options.keymap ? { keymap: options.keymap } : {}),
      label: options.label ?? `${l.manifest.name} code`,
      ...(l.manifest.editor?.indentUnit ? { indent: l.manifest.editor.indentUnit } : {}),
      ...(l.manifest.editor?.wordChars ? { wordChars: l.manifest.editor.wordChars } : {}),
      onRun: () => void playground.runAll(),
      onHover: (position) => setHovered(position ?? undefined),
      ...(options.start === "focus"
        ? {
            onFocus: () => {
              if (l.engine.state.kind === "idle") void playground.activate();
            },
          }
        : {}),
      ...(options.onChange ? { onLocalChange: options.onChange } : {}),
      onChange: (t, remote) => {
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
        if (!remote && options.start === "edit" && l.engine.state.kind === "idle")
          void playground.activate();
        if (remote || l.engine.state.kind !== "ready") return;
        clearTimeout(changeTimer);
        changeTimer = setTimeout(() => {
          for (const o of l.manifest.outputs)
            if (o.triggers.includes("change")) void playground.run(o.id, "change");
        }, 500);
      },
    });
    if (disposed) {
      offState?.();
      editor.destroy();
    }
    // Marks the page set before the editor existed (D52).
    if (marked().length > 0) editor.mark(marked());
    if (l.engine.state.kind === "ready") await connect(l);
    if (!disposed) editorMade(editor);
    return editor;
  };

  const playground: Playground = {
    language,
    failure,
    state,
    download: () => {
      const l = language();
      return l && state().kind === "idle" ? l.engine.download.bytes : undefined;
    },
    outputs: () => language()?.manifest.outputs ?? [],
    items: (output) => items.read(output) ?? [],
    status: (output) => status.read(output) ?? "idle",
    message: (output) => messages.read(output) || undefined,
    activate: async () => {
      await ready();
    },
    run: (output = "run", trigger, origin, args) =>
      produce(output, trigger, origin, (l, trigger, signal) => {
        const decl = l.manifest.outputs.find((o) => o.id === output);
        const selection = editor?.view.state.selection.main;
        const range =
          decl?.needs && editor && selection
            ? {
                start: positionAt(editor.view.state.doc, selection.from),
                end: positionAt(editor.view.state.doc, selection.to),
              }
            : undefined;
        const firstLine = editor?.prefixLines ?? 0;
        return l.engine.produce(
          {
            output,
            textDocument: { uri: uri(l) },
            trigger,
            ...(range ? { range } : {}),
            ...(options.context ? { context: options.context } : {}),
            ...(args === undefined ? {} : { args }),
            ...(firstLine > 0 ? { firstLine } : {}),
          },
          (streamed) => show(l, output, streamed, false),
          signal,
        );
      }),
    runAll: async (origin = "user", args) => {
      const mine = ++runs_;
      const l = await reg.language(options.language);
      const outputs = l.manifest.outputs.filter((o) => o.triggers.includes("run"));
      if (outputs.length === 0) return playground.activate();
      for (const o of outputs) {
        if (mine !== runs_) return;
        await playground.run(o.id, "run", origin, args);
      }
    },
    act: (output, item, action, args) =>
      produce(
        output,
        "demand",
        "user",
        (l, _trigger, signal) =>
          l.engine.action(
            {
              output,
              textDocument: { uri: uri(l) },
              item: item.id ?? "",
              action,
              ...(args === undefined ? {} : { args }),
            },
            (streamed) => show(l, output, streamed, false),
            signal,
          ),
        false,
      ),
    stop: () => {
      const l = language();
      if (l && reg.holders(options.language) <= 1) l.engine.close();
    },
    reset: async () => {
      const l = language();
      // The page resets whatever the server says: one that keeps no sessions
      // may not answer playground/reset.
      if (l && l.engine.state.kind === "ready") await l.engine.reset().catch(() => {});
      items.clear();
      status.clear();
      editor?.setText(options.code);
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
    attach: (host) => {
      attaching = mount(host);
      return attaching;
    },
    editor: () => made,
    text: () => editor?.text() ?? text,
    applyChanges: (changes) => {
      if (editor) editor.applyRemote(changes);
      else {
        text = applyTextChanges(text, changes);
        authoritative = true;
      }
    },
    setCode: (next) => {
      if (editor) editor.applyRemote(diffText(editor.text(), next));
      else {
        text = next;
        authoritative = true;
      }
    },
    seed: (output, given) => {
      const checked = given.flatMap((value) => {
        if (value === null || typeof value !== "object") return [];
        // `svg` is what `onItems`' host adds to a graph item; the item is the rest.
        const { svg: _svg, ...rest } = value as Record<string, unknown>;
        const item = checkItem(rest);
        return typeof item === "string" || item.op === "clear" ? [] : [item];
      });
      void reg
        .language(options.language)
        .then((l) => {
          if (!l.manifest.outputs.some((o) => o.id === output)) return;
          for (const item of checked) seeded.add(item);
          if (status.now(output) !== "running") {
            status.set(output, "idle");
            messages.set(output, "");
          }
          show(l, output, checked, true, false);
        })
        .catch(() => {});
    },
    inert: (item) => seeded.has(item),
    link: (ranges, scroll) => {
      setLinked(ranges);
      editor?.link(ranges, scroll);
    },
    linked,
    mark: (ranges, options) => {
      setMarked(ranges ?? []);
      editor?.mark(ranges ?? [], options?.scroll ?? false);
    },
    marked,
    hovered,
    lineOffset: () => editor?.prefixLines ?? 0,
  };
  return playground;
}
