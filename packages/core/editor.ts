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
import { Compartment, EditorState, type Extension, Prec } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { Tag, tagHighlighter } from "@lezer/highlight";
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

/** The editor's own styles, in the shadow root, on the page's design tokens. */
export const EDITOR_CSS = `
:host { display: block; }
.cm-editor { color: var(--pg-fg, #1f2328); background: var(--pg-code-bg, #f6f8fa);
  border-radius: var(--pg-radius, 6px); font-family: var(--pg-font-mono, ui-monospace, monospace);
  font-size: var(--pg-font-size-code, 0.9em); }
@media (pointer: coarse) {
  /* iOS zooms in on focus into text under 16 px. */
  .cm-editor { font-size: max(16px, var(--pg-font-size-code, 0.9em)); } }
.cm-editor.cm-focused { outline: 2px solid var(--pg-accent, #0969da); outline-offset: 1px; }
.cm-gutters { background: transparent; border: none; color: var(--pg-muted, #6e7781); }
.cm-activeLine, .cm-activeLineGutter { background: var(--pg-active-line, rgba(127,127,127,0.08)); }
.cm-lintRange-error, .cm-lintRange-warning, .cm-lintRange-info, .cm-lintRange-hint {
  background-image: none !important; text-decoration: underline wavy; text-underline-offset: 3px; }
.cm-lintRange-error { text-decoration-color: var(--pg-error, #cf222e); }
.cm-lintRange-warning { text-decoration-color: var(--pg-warning, #9a6700); }
.cm-lintRange-info, .cm-lintRange-hint { text-decoration-color: var(--pg-info, #0969da); }
${ROLES.map((r) => `.pg-t-${r} { color: var(--pg-token-${r}, var(--pg-token-default-${r})); }`).join("\n")}
.pg-t-type { color: var(--pg-token-type, var(--pg-token-default-function)); }
.pg-t-variable { color: var(--pg-token-variable, inherit); }
:host { --pg-token-default-keyword: #cf222e; --pg-token-default-string: #0a3069;
  --pg-token-default-string-expression: #0a3069; --pg-token-default-comment: #6e7781;
  --pg-token-default-constant: #0550ae; --pg-token-default-parameter: #953800;
  --pg-token-default-function: #8250df; --pg-token-default-punctuation: inherit;
  --pg-token-default-link: #0969da; --pg-token-default-inserted: #116329;
  --pg-token-default-deleted: #82071e; --pg-token-default-changed: #953800; }
@media (prefers-color-scheme: dark) { :host { --pg-token-default-keyword: #ff7b72;
  --pg-token-default-string: #a5d6ff; --pg-token-default-string-expression: #a5d6ff;
  --pg-token-default-comment: #8b949e; --pg-token-default-constant: #79c0ff;
  --pg-token-default-parameter: #ffa657; --pg-token-default-function: #d2a8ff;
  --pg-token-default-link: #58a6ff; --pg-token-default-inserted: #7ee787;
  --pg-token-default-deleted: #ffa198; --pg-token-default-changed: #ffa657; } }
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
  onChange?: (text: string) => void;
  /** Accessible name. */
  label?: string;
  /** Key bindings: CodeMirror's (default), or Vim's, loaded on first use. */
  keymap?: Keymap;
}

export type Keymap = "default" | "vim";

export interface Editor {
  view: EditorView;
  /** Connects or disconnects language-server support (from `LSPClient.plugin`). */
  setLanguageServer(extension: Extension | null): void;
  /** Switches the key bindings; Vim's load on first use. */
  setKeymap(keymap: Keymap): Promise<void>;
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
          if (u.docChanged) options.onChange?.(u.state.doc.toString());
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
    text: () => view.state.doc.toString(),
    destroy: () => {
      view.destroy();
      parent.remove();
    },
  };
}
