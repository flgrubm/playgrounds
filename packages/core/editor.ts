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
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  bracketMatching,
  indentUnit,
  StreamLanguage,
  type StreamParser,
  syntaxHighlighting,
} from "@codemirror/language";
import { Compartment, EditorState, type Extension, Prec, Transaction } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { Tag, tagHighlighter } from "@lezer/highlight";
import { checkChanges, type TextChange } from "./changes.ts";
import type { Highlighter, Token } from "./highlight.ts";
import { ROLES } from "./highlight.ts";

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
  "code-bg": "#f6f8fa",
  muted: "#6e7781",
  accent: "#0969da",
  error: "#cf222e",
  warning: "#9a6700",
  info: "#0969da",
  "active-line": "rgba(127, 127, 127, 0.08)",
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
:host .cm-editor { color: ${v("fg")}; background: ${v("code-bg")};
  border-radius: ${v("radius")}; font-family: ${v("font-mono")};
  font-size: var(--pg-font-size-code, 0.9em); }
@media (pointer: coarse) {
  /* iOS zooms in on focus into text under 16 px. */
  :host .cm-editor { font-size: max(16px, var(--pg-font-size-code, 0.9em)); } }
:host .cm-editor.cm-focused { outline: 2px solid ${v("accent")}; outline-offset: 1px; }
:host .cm-editor .cm-gutters { background: transparent; border: none; color: ${v("muted")}; }
:host .cm-editor .cm-activeLine, :host .cm-editor .cm-activeLineGutter {
  background: ${v("active-line")}; }
:host .cm-editor .cm-cursor { border-left-color: ${v("fg")}; }
:host .cm-editor .cm-lintRange-error, :host .cm-editor .cm-lintRange-warning,
:host .cm-editor .cm-lintRange-info, :host .cm-editor .cm-lintRange-hint {
  background-image: none !important; text-decoration: underline wavy; text-underline-offset: 3px; }
:host .cm-editor .cm-lintRange-error { text-decoration-color: ${v("error")}; }
:host .cm-editor .cm-lintRange-warning { text-decoration-color: ${v("warning")}; }
:host .cm-editor .cm-lintRange-info, :host .cm-editor .cm-lintRange-hint {
  text-decoration-color: ${v("info")}; }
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
  doc: string;
  /** The package's highlighting: its highlighter and grammar name. */
  highlighter: Highlighter;
  language: string;
  indent?: string;
  readOnly?: boolean;
  /** Ctrl/⌘+Enter. */
  onRun?: () => void;
  /** After each update that changed the text; `remote` when only remote changes did. */
  onChange?: (text: string, remote: boolean) => void;
  /**
   * Each local transaction that changed the text: its changes, against the
   * text before it, and the text after it.
   */
  onLocalChange?: (changes: TextChange[], text: string) => void;
  /** Accessible name. */
  label?: string;
  /** Key bindings: CodeMirror's (default), or Vim's, loaded on first use. */
  keymap?: Keymap;
  /**
   * Characters of a word besides letters, digits and `_` (the manifest's
   * `editor.wordChars`): completion filters by the word at the cursor.
   */
  wordChars?: string;
}

export type Keymap = "default" | "vim";

export interface Editor {
  view: EditorView;
  /** Connects or disconnects language-server support (from `LSPClient.plugin`). */
  setLanguageServer(extension: Extension | null): void;
  /** Switches the key bindings; Vim's load on first use. */
  setKeymap(keymap: Keymap): Promise<void>;
  /**
   * Applies another writer's changes, against the current text: no undo
   * entry and no `onLocalChange`. Throws a RangeError for an invalid set.
   */
  applyRemote(changes: readonly TextChange[]): void;
  text(): string;
  destroy(): void;
}

export function createEditor(options: EditorOptions): Editor {
  const root = options.host.shadowRoot ?? options.host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [...root.adoptedStyleSheets.filter((s) => s !== sheet), editorSheet()];
  const parent = document.createElement("div");
  parent.setAttribute("part", "editor");
  root.append(parent);

  const lsp = new Compartment();
  const keys = new Compartment();
  const view = new EditorView({
    parent,
    root,
    state: EditorState.create({
      doc: options.doc,
      extensions: [
        lineNumbers(),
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
        EditorView.contentAttributes.of({ "aria-label": options.label ?? "Code" }),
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
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((u) => {
          if (!u.docChanged) return;
          let remote = true;
          for (const tr of u.transactions) {
            if (!tr.docChanged || tr.annotation(Transaction.remote)) continue;
            remote = false;
            if (!options.onLocalChange) continue;
            const changes: TextChange[] = [];
            tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
              changes.push({ from, to, insert: inserted.toString() });
            });
            options.onLocalChange(changes, tr.newDoc.toString());
          }
          options.onChange?.(u.state.doc.toString(), remote);
        }),
        lsp.of([]),
        keys.of([]),
      ],
    }),
  });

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
    setLanguageServer: (extension) => view.dispatch({ effects: lsp.reconfigure(extension ?? []) }),
    setKeymap,
    applyRemote: (changes) => {
      checkChanges(changes, view.state.doc.length);
      if (changes.length === 0) return;
      view.dispatch({
        changes: changes.map(({ from, to, insert }) => ({ from, to, insert })),
        annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
      });
    },
    text: () => view.state.doc.toString(),
    destroy: () => {
      view.destroy();
      parent.remove();
    },
  };
}
