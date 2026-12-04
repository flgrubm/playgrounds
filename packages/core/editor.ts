/**
 * The editor: CodeMirror 6 in a shadow root (docs/plan.md D9–D11).
 *
 * - **Shadow root.** CodeMirror's generated styles then go into a
 *   constructed stylesheet (`adoptedStyleSheets`), which no CSP restricts;
 *   in a document they would be a `<style>` element, which a strict
 *   `style-src` blocks. Custom properties inherit into the shadow root, so
 *   the page's tokens theme it.
 * - **Highlighting** from the package's TextMate grammar before any engine
 *   loads (`textmate`), line by line with the grammar's state carried over.
 * - **LSP** through `@codemirror/lsp-client` on the engine's connection,
 *   once activated: diagnostics, hover, completion and the rest.
 *   `@codemirror/lint` draws diagnostics with a `data:` image, which
 *   `img-src 'self'` refuses; the theme below draws a plain underline.
 * - **Remote changes** (`applyRemote`, D37) are transactions marked
 *   `Transaction.remote`, outside the undo history; the selection maps
 *   through them. `onLocalChange` reports every other change.
 */
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  simplifySelection,
} from "@codemirror/commands";
import {
  formatKeymap,
  hoverTooltips,
  jumpToDefinitionKeymap,
  findReferencesKeymap,
  LSPPlugin,
  renameKeymap,
  serverCompletion,
  signatureHelp,
} from "@codemirror/lsp-client";
import { forEachDiagnostic, setDiagnosticsEffect } from "@codemirror/lint";
import {
  bracketMatching,
  indentUnit,
  StreamLanguage,
  type StreamParser,
  syntaxHighlighting,
} from "@codemirror/language";
import {
  ChangeSet,
  Compartment,
  EditorSelection,
  EditorState,
  type Extension,
  Prec,
  StateEffect,
  StateField,
  type Text,
  Transaction,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  WidgetType,
} from "@codemirror/view";
import { Tag, tagHighlighter } from "@lezer/highlight";
import type { Diagnostic, Position, Range } from "../protocol/index.ts";
import { checkChanges, diffText, type TextChange } from "./changes.ts";
import type { Highlighter, Token } from "./highlight.ts";
import { ROLES } from "./highlight.ts";
import { hintText, inlayHintsExtension, requestHints } from "./inlay-hints.ts";
import { semanticTokensExtension } from "./semantic-tokens.ts";
import { type Prefix, type PrefixLayout, prefixLayout } from "./prefix.ts";

export type { Diagnostic, Position, Range };

/** The language server's hover (D66): its text, as HTML made safe, and as plain text. */
export interface HoverInfo {
  text: string;
  html: string;
  /** The range it is about, when the server says. */
  range?: Range;
}

/** An inlay hint (D66): its label as one string. */
export interface HintInfo {
  position: Position;
  label: string;
  /** 1: a type, 2: a parameter. */
  kind?: number;
  paddingLeft?: boolean;
  paddingRight?: boolean;
}

/** The offset of a position, clamped to the document. */
export function offsetOf(doc: Text, p: Position): number {
  if (p.line >= doc.lines) return doc.length;
  const line = doc.line(Math.max(0, p.line) + 1);
  return Math.min(line.from + Math.max(0, p.character), line.to);
}

/** The position of an offset. */
export function positionAt(doc: Text, offset: number): Position {
  const line = doc.lineAt(offset);
  return { line: line.number - 1, character: offset - line.from };
}

/** A layer of marks over document ranges, replaced as a whole by its effect. */
function markLayer(className: string) {
  const set = StateEffect.define<{ from: number; to: number }[]>();
  const mark = Decoration.mark({ class: className });
  const field = StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(marks, tr) {
      let next = marks.map(tr.changes);
      for (const effect of tr.effects)
        if (effect.is(set))
          next = Decoration.set(
            effect.value.filter((r) => r.to > r.from).map((r) => mark.range(r.from, r.to)),
            true,
          );
      return next;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
  return { set, field };
}

/** Ranges an output links to while it is hovered (`Editor.link`, D39). */
const linked = markLayer("pg-linked");
/** Ranges the page marks until it changes them (`Editor.mark`, D52). */
const marked = markLayer("pg-marked");

/** Unfolds or folds the prelude. */
const togglePrelude = StateEffect.define<boolean>();

/** The prelude's first line: a button that unfolds it, or folds it again. */
class PreludeToggle extends WidgetType {
  readonly lines: number;
  readonly open: boolean;
  constructor(lines: number, open: boolean) {
    super();
    this.lines = lines;
    this.open = open;
  }
  override eq(other: PreludeToggle): boolean {
    return other.lines === this.lines && other.open === this.open;
  }
  toDOM(view: EditorView): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "pg-prelude-toggle";
    button.setAttribute("aria-expanded", String(this.open));
    button.textContent = `${this.open ? "▾" : "▸"} Prelude (${this.lines} ${this.lines === 1 ? "line" : "lines"})`;
    button.addEventListener("click", () =>
      view.dispatch({ effects: togglePrelude.of(!this.open) }),
    );
    return button;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

/**
 * The prefix in the editor (packages/protocol/prefix.ts, D49): read-only, the setup
 * hidden, the prelude folded behind a toggle, the cursor stepping over what
 * is hidden, and line numbers counted from the code.
 */
function prefixExtension(layout: PrefixLayout): Extension {
  const hidden = (state: EditorState, open: boolean) => {
    const ranges = [];
    // A block replacement covers whole lines: up to the line break before the next part.
    if (layout.setupEnd > 0)
      ranges.push(Decoration.replace({ block: true }).range(0, layout.setupEnd - 1));
    if (layout.end > layout.setupEnd) {
      const toggle = new PreludeToggle(layout.preludeLines, open);
      if (open) {
        ranges.push(
          Decoration.widget({ widget: toggle, block: true, side: -1 }).range(layout.setupEnd),
        );
        for (let at = layout.setupEnd; at < layout.end; ) {
          const line = state.doc.lineAt(at);
          ranges.push(Decoration.line({ class: "pg-prelude-line" }).range(line.from));
          at = line.to + 1;
        }
      } else
        ranges.push(
          Decoration.replace({ widget: toggle, block: true }).range(
            layout.setupEnd,
            layout.end - 1,
          ),
        );
    }
    return Decoration.set(ranges, true);
  };
  const folds = StateField.define<{ open: boolean; decorations: DecorationSet }>({
    create: (state) => ({ open: false, decorations: hidden(state, false) }),
    update(value, tr) {
      for (const effect of tr.effects)
        if (effect.is(togglePrelude) && effect.value !== value.open)
          return { open: effect.value, decorations: hidden(tr.state, effect.value) };
      // The prefix never changes, so its decorations keep their places.
      return value;
    },
    provide: (field) => [
      EditorView.decorations.from(field, (v) => v.decorations),
      EditorView.atomicRanges.of((view) => view.state.field(field).decorations),
    ],
  });
  const prefixLines = layout.setupLines + layout.preludeLines;
  return [
    folds,
    // The prefix is not the reader's. A change within it is dropped; one that
    // reaches from it into the code (select all, then type) is cut to start
    // where the code starts, keeping what it inserts, the cursor after it.
    EditorState.transactionFilter.of((tr) => {
      let touches = false;
      tr.changes.iterChangedRanges((fromA) => {
        if (fromA < layout.end) touches = true;
      });
      if (!touches) return tr;
      const changes: { from: number; to: number; insert: Text }[] = [];
      tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
        if (toA <= layout.end && fromA < layout.end) return;
        const from = Math.max(fromA, layout.end);
        changes.push({ from, to: toA, insert: inserted });
      });
      const set = ChangeSet.of(changes, tr.startState.doc.length);
      const head = Math.max(tr.startState.selection.main.head, layout.end);
      return {
        changes: set,
        selection: EditorSelection.single(set.mapPos(head, 1)),
        effects: tr.effects,
        scrollIntoView: tr.scrollIntoView,
      };
    }),
    lineNumbers({ formatNumber: (n) => (n > prefixLines ? String(n - prefixLines) : "") }),
    // Select all selects the reader's code: a selection over the hidden lines
    // would let the browser's own editing reach them.
    keymap.of([
      {
        key: "Mod-a",
        run: (view) => {
          view.dispatch({
            selection: EditorSelection.single(layout.end, view.state.doc.length),
            userEvent: "select",
          });
          return true;
        },
      },
    ]),
  ];
}

type GrammarState = ReturnType<Highlighter["tokenizeLine"]>["state"];

/** One Lezer tag per role, so that CodeMirror's highlighter gives the same classes as `toHtml`. */
const TAGS = Object.fromEntries(ROLES.map((role) => [`pg-t-${role}`, Tag.define()])) as Record<
  string,
  Tag
>;

interface LineState {
  /** The grammar's state at the start of the current line. */
  state: GrammarState;
  /** The current line's tokens and the state after it, once tokenized. */
  tokens: Token[];
  after: GrammarState;
}

/** A CodeMirror language from a TextMate grammar (docs/plan.md D9). */
export function textmate(highlighter: Highlighter, language: string): Extension {
  const parser: StreamParser<LineState> = {
    name: language,
    startState: () => ({ state: undefined, tokens: [], after: undefined }),
    copyState: (s) => ({ state: s.state, tokens: s.tokens, after: s.after }),
    token(stream, s) {
      if (stream.sol()) {
        const result = highlighter.tokenizeLine(language, stream.string, s.state);
        s.tokens = result.tokens;
        s.after = result.state;
      }
      const token = s.tokens.find((t) => t.from <= stream.pos && t.to > stream.pos);
      stream.pos = token ? token.to : stream.string.length;
      if (stream.eol()) s.state = s.after;
      const role = token?.classes.split(" ").find((c) => c in TAGS);
      return role ?? null;
    },
    blankLine(s) {
      s.state = highlighter.tokenizeLine(language, "", s.state).state;
    },
    tokenTable: TAGS,
  };
  return [
    StreamLanguage.define(parser),
    syntaxHighlighting(
      tagHighlighter(Object.entries(TAGS).map(([cls, tag]) => ({ tag, class: cls }))),
    ),
  ];
}

/** The light defaults, for an editor outside a `.pg` (which sets `--pgd-*`). */
const LIGHT: Record<string, string> = {
  fg: "#1f2328",
  bg: "#ffffff",
  border: "#d0d7de",
  font: "system-ui, sans-serif",
  "code-bg": "#f6f8fa",
  muted: "#6e7781",
  accent: "#0969da",
  error: "#cf222e",
  warning: "#9a6700",
  info: "#0969da",
  "active-line": "rgba(127, 127, 127, 0.08)",
  linked: "rgba(212, 167, 44, 0.35)",
  marked: "rgba(9, 105, 218, 0.18)",
  radius: "6px",
  "font-mono": "ui-monospace, monospace",
  "token-keyword": "#cf222e",
  "token-string": "#0a3069",
  "token-string-expression": "#0a3069",
  "token-comment": "#6e7781",
  "token-constant": "#0550ae",
  "token-parameter": "#953800",
  "token-function": "#8250df",
  "token-punctuation": "inherit",
  "token-link": "#0969da",
  "token-inserted": "#116329",
  "token-deleted": "#82071e",
  "token-changed": "#953800",
};
/** A token: the site's `--pg-*`, else playground.css's default, else the light one. */
const v = (name: string) => `var(--pg-${name}, var(--pgd-${name}, ${LIGHT[name] ?? "inherit"}))`;

/**
 * The editor's own styles, in the shadow root, on the page's design tokens.
 * Rules start with `:host .cm-editor` to outrank CodeMirror's base theme
 * (`.ͼ2 .cm-activeLine` and the like), whose sheet comes later.
 */
export const EDITOR_CSS = `
:host { display: block; }
.pg-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%);
  white-space: nowrap; }
.pg-inlay-hint { color: ${v("muted")}; font-style: italic; }
:host .cm-editor { color: ${v("fg")}; background: var(--pg-editor-bg, ${v("code-bg")});
  border: var(--pg-editor-border, none); border-radius: var(--pg-editor-radius, ${v("radius")});
  font-family: ${v("font-mono")}; font-size: var(--pg-font-size-code, 0.9em); }
/* The editor's geometry as tokens, so that a page can match a static code block line for line (D65). */
:host .cm-editor .cm-scroller { line-height: var(--pg-line-height, 1.4); }
:host .cm-editor .cm-content { padding-block: var(--pg-editor-padding-block, 4px); }
:host .cm-editor .cm-line { padding-inline: var(--pg-editor-padding-inline, 6px 2px); }
:host .cm-editor .cm-gutters { display: var(--pg-editor-gutters, flex); }
@media (pointer: coarse) {
  /* iOS zooms in on focus into text under 16 px. */
  :host .cm-editor { font-size: max(16px, var(--pg-font-size-code, 0.9em)); } }
:host .cm-editor.cm-focused { outline: 2px solid ${v("accent")}; outline-offset: 1px; }
:host .cm-editor .cm-gutters { background: transparent; border: none; color: ${v("muted")}; }
:host .cm-editor .cm-activeLine, :host .cm-editor .cm-activeLineGutter {
  background: ${v("active-line")}; }
:host .cm-editor .cm-cursor { border-left-color: ${v("fg")}; }
:host .cm-editor .pg-prelude-toggle { font: inherit; font-size: 0.85em; color: ${v("muted")};
  background: none; border: none; padding: 0.1rem 0.25rem; cursor: pointer; }
:host .cm-editor .pg-prelude-toggle:focus-visible { outline: 2px solid ${v("accent")}; }
:host .cm-editor .pg-prelude-line { opacity: 0.7; }
:host .cm-editor .pg-marked { background: ${v("marked")}; border-radius: 2px; }
:host .cm-editor .pg-linked { background: ${v("linked")}; border-radius: 2px; }
:host .cm-editor .cm-lintRange-error, :host .cm-editor .cm-lintRange-warning,
:host .cm-editor .cm-lintRange-info, :host .cm-editor .cm-lintRange-hint {
  background-image: none !important; text-decoration: underline wavy; text-underline-offset: 3px; }
:host .cm-editor .cm-lintRange-error { text-decoration-color: ${v("error")}; }
:host .cm-editor .cm-lintRange-warning { text-decoration-color: ${v("warning")}; }
:host .cm-editor .cm-lintRange-info, :host .cm-editor .cm-lintRange-hint {
  text-decoration-color: ${v("info")}; }
/* Tooltips (hover, diagnostics, completion) on the page's tokens, so a host can match its own (D66). */
:host .cm-editor .cm-tooltip { color: var(--pg-tooltip-fg, ${v("fg")});
  background: var(--pg-tooltip-bg, ${v("bg")});
  border: var(--pg-tooltip-border, 1px solid ${v("border")});
  border-radius: var(--pg-tooltip-radius, ${v("radius")}); }
:host .cm-editor .cm-tooltip-section:not(:first-child) { border-top: 1px solid ${v("border")}; }
:host .cm-editor .cm-tooltip-hover, :host .cm-editor .cm-tooltip-lint,
:host .cm-editor .cm-completionInfo, :host .cm-editor .cm-lsp-signature-tooltip {
  font-family: var(--pg-tooltip-font, ${v("font")}); }
:host .cm-editor .cm-tooltip :is(code, pre) { font-family: ${v("font-mono")}; }
:host .cm-editor .cm-diagnostic-error { border-left-color: ${v("error")}; }
:host .cm-editor .cm-diagnostic-warning { border-left-color: ${v("warning")}; }
:host .cm-editor .cm-diagnostic-info, :host .cm-editor .cm-diagnostic-hint {
  border-left-color: ${v("info")}; }
${ROLES.map((r) => `.pg-t-${r} { color: ${v(`token-${r}`)}; }`).join("\n")}
.pg-t-type { color: var(--pg-token-type, ${v("token-function")}); }
.pg-t-variable { color: var(--pg-token-variable, inherit); }
`;

let sheet: CSSStyleSheet | undefined;
function editorSheet(): CSSStyleSheet {
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(EDITOR_CSS);
  }
  return sheet;
}

export interface EditorOptions {
  /** The element whose shadow root holds the editor (created when it has none). */
  host: HTMLElement;
  /** The reader's code. */
  doc: string;
  /** Text before the code that the package sees, not the reader's (D49). */
  prefix?: Prefix;
  /** The package's highlighting: its highlighter and grammar name. */
  highlighter: Highlighter;
  language: string;
  indent?: string;
  readOnly?: boolean;
  /** Ctrl/⌘+Enter. */
  onRun?: () => void;
  /** After each update that changed the code; `remote` when only remote changes did. */
  onChange?: (text: string, remote: boolean) => void;
  /**
   * Each local transaction that changed the code: its changes, against the
   * code before it (offsets in the code, not the document), and the code after it.
   */
  onLocalChange?: (changes: TextChange[], text: string) => void;
  /** The document position under the pointer, as it moves; `null` when it leaves. */
  onHover?: (position: Position | null) => void;
  /** The editor takes focus. */
  onFocus?: () => void;
  /** Accessible name. */
  label?: string;
  /** Key bindings: CodeMirror's (default), or Vim's, loaded on first use. */
  keymap?: Keymap;
  /**
   * Characters of a word besides letters, digits and `_` (the manifest's
   * `editor.wordChars`): completion filters by the word at the cursor.
   */
  wordChars?: string;
  /** Editor features to leave out (`disable`): the server's ones, and the editor's own marks of them. */
  disable?: readonly EditorFeature[];
  /** What Ctrl/Cmd+I says while no language server answers (default: a plain sentence). */
  unavailable?: () => string;
}

export type Keymap = "default" | "vim";

/** What `disable` may name (docs/plan.md D69). `semantic-tokens` keeps the grammar's colours. */
export type EditorFeature =
  | "semantic-tokens"
  | "signature-help"
  | "inlay-hints"
  | "completion"
  | "hover";

export const EDITOR_FEATURES: readonly EditorFeature[] = [
  "semantic-tokens",
  "signature-help",
  "inlay-hints",
  "completion",
  "hover",
];

/** The extensions that go with a language server, each unless disabled. */
function serverFeatures(disable: ReadonlySet<EditorFeature>): Extension[] {
  return [
    disable.has("completion") ? [] : serverCompletion(),
    disable.has("hover") ? [] : hoverTooltips(),
    keymap.of([...formatKeymap, ...renameKeymap, ...jumpToDefinitionKeymap, ...findReferencesKeymap]),
    disable.has("signature-help") ? [] : signatureHelp(),
    disable.has("semantic-tokens") ? [] : semanticTokensExtension,
    disable.has("inlay-hints") ? [] : inlayHintsExtension,
  ];
}

export interface Editor {
  view: EditorView;
  /** Connects or disconnects language-server support (from `LSPClient.plugin`). */
  setLanguageServer(extension: Extension | null): void;
  /** Switches the key bindings; Vim's load on first use. */
  setKeymap(keymap: Keymap): Promise<void>;
  /**
   * Applies another writer's changes, against the current code: no undo
   * entry and no `onLocalChange`. Throws a RangeError for an invalid set.
   */
  applyRemote(changes: readonly TextChange[]): void;
  /** Applies changes as the reader's own typing: an undo entry, `onLocalChange`. */
  applyLocal(changes: readonly TextChange[]): void;
  /** The selection in the code, as offsets into it (clamped to the code). */
  selection(): { from: number; to: number };
  /** Replaces the code as a local change (Reset): one undo entry, `onLocalChange`. */
  setText(text: string): void;
  /** Lines of the document before the code (D49); 0 without a prefix. */
  readonly prefixLines: number;
  /**
   * Marks ranges an output links to (none clears them); with `scroll`,
   * scrolls the first into view.
   */
  link(ranges: readonly Range[], scroll?: boolean): void;
  /** Marks ranges until the next call (none clears them), as `link` does but kept (D52). */
  mark(ranges: readonly Range[], scroll?: boolean): void;
  /** The reader's code, without the prefix. */
  text(): string;
  /**
   * The language server's hover at a document position (D66); null when it
   * says nothing, or before the editor is connected to it.
   */
  hover(position: Position): Promise<HoverInfo | null>;
  /** The server's inlay hints over a document range (all by default); none before it is connected. */
  inlayHints(range?: Range): Promise<HintInfo[]>;
  /** The diagnostics the server gave last, mapped over edits since, in document positions. */
  diagnostics(): Diagnostic[];
  /** Calls `listener` each time the server gives new diagnostics; returns the unsubscribe. */
  onDiagnostics(listener: (diagnostics: Diagnostic[]) => void): () => void;
  /**
   * Inserts text as the reader's own typing (one undo entry, `onLocalChange`),
   * at the end of the code or at the cursor; false in a read-only editor.
   */
  insert(text: string, at: "end" | "cursor"): boolean;
  /** Takes focus, the cursor moved to the start or end of the code if asked. */
  focus(at?: "start" | "end"): void;
  destroy(): void;
}

/** What a screen reader hears about the editor's keys: Tab indents, and does not trap (D61). */
function keysDescription(run: boolean): string {
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? "Command" : "Control";
  return [
    "Tab indents; Escape, then Tab, leaves the editor.",
    `${mod}+I reads the type at the cursor.`,
    ...(run ? [`${mod}+Enter runs the code.`] : []),
  ].join(" ");
}

type Marked = string | { language: string; value: string } | { kind: string; value: string };

/** The language server's hover at a position; null when it says nothing or is not connected. */
async function hoverAt(view: EditorView, position: Position): Promise<HoverInfo | null> {
  const plugin = LSPPlugin.get(view);
  if (!plugin) return null;
  plugin.client.sync();
  const hover = await plugin.client.request<
    { textDocument: { uri: string }; position: Position },
    { contents: Marked | Marked[]; range?: Range } | null
  >("textDocument/hover", { textDocument: { uri: plugin.uri }, position });
  if (!hover) return null;
  const parts = Array.isArray(hover.contents) ? hover.contents : [hover.contents];
  const html = parts
    .map((p) =>
      typeof p === "string"
        ? plugin.docToHTML(p, "markdown")
        : "kind" in p
          ? plugin.docToHTML({
              kind: p.kind === "markdown" ? "markdown" : "plaintext",
              value: p.value,
            })
          : plugin.docToHTML(`\`\`\`${p.language}\n${p.value}\n\`\`\``, "markdown"),
    )
    .join("\n");
  // Fences are markup, not words: a screen reader would say them.
  const text = (new DOMParser().parseFromString(html, "text/html").body.textContent ?? "")
    .replace(/^\s*```.*$/gm, "")
    .trim();
  if (text === "") return null;
  return { text, html, ...(hover.range ? { range: hover.range } : {}) };
}

/** The language server's hover at the cursor, as plain text for a screen reader. */
async function hoverText(view: EditorView, unavailable: () => string): Promise<string> {
  if (!LSPPlugin.get(view)) return unavailable();
  const hover = await hoverAt(
    view,
    positionAt(view.state.doc, view.state.selection.main.head),
  ).catch(() => null);
  return hover?.text ?? "Nothing to say here.";
}

const SEVERITY = { error: 1, warning: 2, info: 3, hint: 4 } as const;

/** The diagnostics the editor shows, as LSP gives them, in document positions. */
function diagnosticsIn(state: EditorState): Diagnostic[] {
  const out: Diagnostic[] = [];
  forEachDiagnostic(state, (d, from, to) => {
    out.push({
      range: { start: positionAt(state.doc, from), end: positionAt(state.doc, to) },
      severity: SEVERITY[d.severity],
      message: d.message,
      ...(d.source ? { source: d.source } : {}),
    });
  });
  return out;
}

export function createEditor(options: EditorOptions): Editor {
  const root = options.host.shadowRoot ?? options.host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [...root.adoptedStyleSheets.filter((s) => s !== sheet), editorSheet()];
  const parent = document.createElement("div");
  parent.setAttribute("part", "editor");
  // The keys, for a screen reader; and where Control+I says the hover.
  const described = `pg-keys-${Math.random().toString(36).slice(2)}`;
  const description = document.createElement("span");
  description.id = described;
  description.hidden = true;
  description.textContent = keysDescription(!!options.onRun);
  const said = document.createElement("div");
  said.className = "pg-sr";
  said.setAttribute("aria-live", "polite");
  root.append(description, said, parent);

  const lsp = new Compartment();
  const disabled = new Set<EditorFeature>(options.disable ?? []);
  const keys = new Compartment();
  const diagnosticListeners = new Set<(diagnostics: Diagnostic[]) => void>();
  const layout = prefixLayout(options.prefix);
  const start = layout.end;
  const code = (doc: Text) => doc.sliceString(start);
  const view = new EditorView({
    parent,
    root,
    state: EditorState.create({
      doc: layout.text + options.doc,
      extensions: [
        start > 0 ? prefixExtension(layout) : lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        drawSelection(),
        history(),
        bracketMatching(),
        closeBrackets(),
        autocompletion(),
        indentUnit.of(options.indent ?? "  "),
        options.wordChars
          ? EditorState.languageData.of(() => [{ wordChars: options.wordChars }])
          : [],
        textmate(options.highlighter, options.language),
        EditorState.readOnly.of(options.readOnly ?? false),
        EditorView.contentAttributes.of({
          "aria-label": options.label ?? "Code",
          "aria-describedby": described,
        }),
        keymap.of([
          ...(options.onRun
            ? [
                {
                  key: "Mod-Enter",
                  run: () => {
                    options.onRun?.();
                    return true;
                  },
                  preventDefault: true,
                },
              ]
            : []),
          ...closeBracketsKeymap,
          ...completionKeymap,
          {
            // After completion's own Escape: the next Tab leaves the editor.
            key: "Escape",
            run: (view) => {
              simplifySelection(view);
              // Held until another key is pressed or focus leaves (A20), not for 2 s.
              view.setTabFocusMode(true);
              return true;
            },
          },
          {
            key: "Mod-i",
            run: (view) => {
              void hoverText(
                view,
                options.unavailable ?? (() => "Nothing yet: the language server is not running."),
              ).then((text) => {
                said.textContent = "";
                said.textContent = text;
              });
              return true;
            },
            preventDefault: true,
          },
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((u) => {
          if (
            diagnosticListeners.size > 0 &&
            u.transactions.some((tr) => tr.effects.some((e) => e.is(setDiagnosticsEffect)))
          ) {
            const now = diagnosticsIn(u.state);
            for (const listener of diagnosticListeners) listener(now);
          }
          if (!u.docChanged) return;
          let remote = true;
          for (const tr of u.transactions) {
            if (!tr.docChanged || tr.annotation(Transaction.remote)) continue;
            remote = false;
            if (!options.onLocalChange) continue;
            const changes: TextChange[] = [];
            tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
              changes.push({ from: from - start, to: to - start, insert: inserted.toString() });
            });
            options.onLocalChange(changes, code(tr.newDoc));
          }
          options.onChange?.(code(u.state.doc), remote);
        }),
        lsp.of([]),
        keys.of([]),
        linked.field,
        marked.field,
        options.onHover
          ? EditorView.domEventHandlers({
              mousemove: (event, view) => {
                const at = view.posAtCoords({ x: event.clientX, y: event.clientY });
                options.onHover?.(at === null ? null : positionAt(view.state.doc, at));
              },
              mouseleave: () => {
                options.onHover?.(null);
              },
            })
          : [],
        EditorView.domEventHandlers({
          keydown: (event, view) => {
            if (event.key !== "Tab" && event.key !== "Escape" && event.key !== "Shift")
              view.setTabFocusMode(false);
          },
          blur: (_event, view) => {
            view.setTabFocusMode(false);
          },
        }),
        options.onFocus
          ? EditorView.domEventHandlers({
              focus: () => {
                options.onFocus?.();
              },
            })
          : [],
      ],
    }),
  });

  /** Replaces a mark layer's ranges; scrolls the first into view without taking focus. */
  const setMarks = (set: typeof linked.set, ranges: readonly Range[], scroll: boolean): void => {
    const doc = view.state.doc;
    const marks = ranges
      .map((r) => ({ from: offsetOf(doc, r.start), to: offsetOf(doc, r.end) }))
      .map((r) => (r.from <= r.to ? r : { from: r.to, to: r.from }));
    const first = marks[0];
    view.dispatch({
      effects: [
        set.of(marks),
        ...(scroll && first ? [EditorView.scrollIntoView(first.from, { y: "nearest" })] : []),
      ],
    });
  };

  let wanted: Keymap = "default";
  const setKeymap = async (keymap: Keymap) => {
    wanted = keymap;
    // Vim's bindings come first: they take keys in normal mode before the others.
    const extension =
      keymap === "vim" ? Prec.highest((await import("@replit/codemirror-vim")).vim()) : [];
    if (wanted === keymap) view.dispatch({ effects: keys.reconfigure(extension) });
  };
  if (options.keymap === "vim") void setKeymap("vim");

  return {
    view,
    setLanguageServer: (extension) =>
      view.dispatch({
        effects: lsp.reconfigure(extension ? [extension, serverFeatures(disabled)] : []),
      }),
    setKeymap,
    applyRemote: (changes) => {
      checkChanges(changes, view.state.doc.length - start);
      if (changes.length === 0) return;
      view.dispatch({
        changes: changes.map(({ from, to, insert }) => ({
          from: from + start,
          to: to + start,
          insert,
        })),
        annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
      });
    },
    applyLocal: (changes) => {
      checkChanges(changes, view.state.doc.length - start);
      if (changes.length === 0) return;
      view.dispatch({
        changes: changes.map(({ from, to, insert }) => ({
          from: from + start,
          to: to + start,
          insert,
        })),
        userEvent: "input.type",
      });
    },
    selection: () => {
      const { from, to } = view.state.selection.main;
      return { from: Math.max(0, from - start), to: Math.max(0, to - start) };
    },
    setText: (text) => {
      const changes = diffText(code(view.state.doc), text);
      if (changes.length > 0)
        view.dispatch({
          changes: changes.map(({ from, to, insert }) => ({
            from: from + start,
            to: to + start,
            insert,
          })),
        });
    },
    prefixLines: layout.setupLines + layout.preludeLines,
    link: (ranges, scroll = false) => setMarks(linked.set, ranges, scroll),
    mark: (ranges, scroll = false) => setMarks(marked.set, ranges, scroll),
    text: () => code(view.state.doc),
    hover: (position) => hoverAt(view, position),
    inlayHints: async (range) => {
      const plugin = LSPPlugin.get(view);
      if (!plugin) return [];
      const { hints } = await requestHints(plugin, range);
      return hints.map((h) => ({
        position: h.position,
        label: hintText({ ...h, paddingLeft: false, paddingRight: false }),
        ...(h.kind === undefined ? {} : { kind: h.kind }),
        ...(h.paddingLeft ? { paddingLeft: true } : {}),
        ...(h.paddingRight ? { paddingRight: true } : {}),
      }));
    },
    diagnostics: () => diagnosticsIn(view.state),
    onDiagnostics: (listener) => {
      diagnosticListeners.add(listener);
      return () => diagnosticListeners.delete(listener);
    },
    insert: (text, at) => {
      if (view.state.readOnly) return false;
      const state = view.state;
      const spec =
        at === "end"
          ? {
              changes: { from: state.doc.length, insert: text },
              selection: EditorSelection.cursor(state.doc.length + text.length),
            }
          : state.replaceSelection(text);
      view.dispatch(spec, { userEvent: "input.type", scrollIntoView: true });
      return true;
    },
    focus: (at) => {
      if (at)
        view.dispatch({
          selection: EditorSelection.cursor(at === "end" ? view.state.doc.length : start),
          scrollIntoView: true,
        });
      view.focus();
    },
    destroy: () => {
      view.destroy();
      parent.remove();
    },
  };
}
