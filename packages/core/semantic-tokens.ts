/**
 * LSP semantic tokens in the editor (docs/plan.md D3, O8): after edits, ask
 * the server for `textDocument/semanticTokens/full` and mark its tokens with
 * the same classes as the grammar's (`pg-t-<role>`), plus `pg-t-type` and
 * `pg-t-variable`, which only a server can tell. `@codemirror/lsp-client`
 * has no semantic tokens; this is an `LSPClientExtension` for it.
 */
import { type LSPClientExtension, LSPPlugin } from "@codemirror/lsp-client";
import { RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";

/** LSP's standard token types, and the class each gets. */
export const CLASSES: Record<string, string> = {
  namespace: "pg-t-type",
  type: "pg-t-type",
  class: "pg-t-type",
  enum: "pg-t-type",
  interface: "pg-t-type",
  struct: "pg-t-type",
  typeParameter: "pg-t-type",
  parameter: "pg-t-parameter",
  variable: "pg-t-variable",
  property: "pg-t-variable",
  enumMember: "pg-t-constant",
  event: "pg-t-variable",
  function: "pg-t-function",
  method: "pg-t-function",
  macro: "pg-t-keyword",
  keyword: "pg-t-keyword",
  modifier: "pg-t-keyword",
  comment: "pg-t-comment",
  string: "pg-t-string",
  number: "pg-t-constant",
  regexp: "pg-t-string",
  operator: "pg-t-punctuation",
  decorator: "pg-t-function",
};

export const setTokens = StateEffect.define<DecorationSet>();

export const tokensField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setTokens)) return e.value;
    return value.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

interface Legend {
  tokenTypes: string[];
}

/** Marks from LSP's relative encoding: [deltaLine, deltaStart, length, type, modifiers]*. */
export function decodeTokens(
  data: readonly number[],
  legend: Legend,
): { line: number; character: number; length: number; className: string }[] {
  const out: { line: number; character: number; length: number; className: string }[] = [];
  let line = 0;
  let character = 0;
  for (let i = 0; i + 4 < data.length; i += 5) {
    const [dLine, dStart, length, type] = [
      data[i],
      data[i + 1],
      data[i + 2],
      data[i + 3],
    ] as number[];
    if (dLine === undefined || dStart === undefined || length === undefined || type === undefined)
      break;
    line += dLine;
    character = dLine === 0 ? character + dStart : dStart;
    const className = CLASSES[legend.tokenTypes[type] ?? ""];
    if (className && length > 0) out.push({ line, character, length, className });
  }
  return out;
}

const marks = new Map<string, Decoration>();
export const mark = (className: string) => {
  let m = marks.get(className);
  if (!m) {
    m = Decoration.mark({ class: className });
    marks.set(className, m);
  }
  return m;
};

const plugin = ViewPlugin.fromClass(
  class {
    timer: ReturnType<typeof setTimeout> | undefined;
    version = 0;
    readonly view: EditorView;
    constructor(view: EditorView) {
      this.view = view;
      this.schedule(50);
    }
    update(u: ViewUpdate) {
      if (u.docChanged) this.schedule(400);
    }
    schedule(ms: number) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.refresh(), ms);
    }
    async refresh() {
      const lsp = LSPPlugin.get(this.view);
      const provider = lsp?.client.serverCapabilities?.semanticTokensProvider as
        | { legend?: Legend; full?: unknown }
        | undefined;
      if (!lsp || !provider?.legend || !provider.full) return;
      const version = ++this.version;
      lsp.client.sync();
      let result: { data?: number[] } | null;
      try {
        result = await lsp.client.request<object, { data?: number[] } | null>(
          "textDocument/semanticTokens/full",
          { textDocument: { uri: lsp.uri } },
        );
      } catch {
        return;
      }
      if (version !== this.version || !result?.data) return;
      // Positions are the synced document's; map them over what changed since.
      const synced = lsp.syncedDoc;
      const builder = new RangeSetBuilder<Decoration>();
      const ranges = decodeTokens(result.data, provider.legend)
        .map((t) => {
          const from = lsp.fromPosition({ line: t.line, character: t.character }, synced);
          const to = Math.min(from + t.length, synced.length);
          return {
            from: lsp.unsyncedChanges.mapPos(from, 1),
            to: lsp.unsyncedChanges.mapPos(to, -1),
            className: t.className,
          };
        })
        .filter((r) => r.from < r.to && r.to <= this.view.state.doc.length)
        .sort((a, b) => a.from - b.from || a.to - b.to);
      for (const r of ranges) builder.add(r.from, r.to, mark(r.className));
      this.view.dispatch({ effects: setTokens.of(builder.finish()) });
    }
    destroy() {
      clearTimeout(this.timer);
    }
  },
);

/** The editor's side: marks the server's tokens. An editor adds it unless `disable` names `semantic-tokens`. */
export const semanticTokensExtension = [tokensField, plugin];

/** The extension for `LSPClient`'s `extensions`: the capability (the editor adds its own side). */
export function semanticTokens(): LSPClientExtension {
  return {
    clientCapabilities: {
      textDocument: {
        semanticTokens: {
          requests: { full: true },
          tokenTypes: Object.keys(CLASSES),
          tokenModifiers: [],
          formats: ["relative"],
        },
      },
    },
  };
}
