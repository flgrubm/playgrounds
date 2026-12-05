/**
 * LSP inlay hints in the editor (docs/plan.md D61): after edits, ask the
 * server for `textDocument/inlayHint` over the whole document and show each
 * hint as quiet text at its place, such as a value's type after its
 * definition. `@codemirror/lsp-client` has no inlay hints; this is an
 * `LSPClientExtension` for them, asked for only from a server that offers
 * them (`inlayHintProvider`).
 */
import { type LSPClientExtension, LSPPlugin } from "@codemirror/lsp-client";
import { RangeSetBuilder, StateEffect, StateField, type Text } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";

/** An inlay hint as LSP gives it, in the fields read here. */
export interface InlayHint {
  position: { line: number; character: number };
  label: string | { value: string }[];
  /** 1: a type, 2: a parameter. */
  kind?: number;
  paddingLeft?: boolean;
  paddingRight?: boolean;
}

/**
 * The server's hints over `range` of the document (all of it by default),
 * after it has the editor's text, and that text, which their positions are
 * in; none from a server without them.
 */
export async function requestHints(
  lsp: LSPPlugin,
  range?: { start: { line: number; character: number }; end: { line: number; character: number } },
): Promise<{ hints: InlayHint[]; doc: Text }> {
  if (!lsp.client.serverCapabilities?.inlayHintProvider) return { hints: [], doc: lsp.syncedDoc };
  lsp.client.sync();
  const synced = lsp.syncedDoc;
  const hints = await lsp.client.request<object, InlayHint[] | null>("textDocument/inlayHint", {
    textDocument: { uri: lsp.uri },
    range: range ?? {
      start: { line: 0, character: 0 },
      end: lsp.toPosition(synced.length, synced),
    },
  });
  return { hints: hints ?? [], doc: synced };
}

/** A hint's text: its label, or its label's parts joined, with its padding. */
export function hintText(hint: InlayHint): string {
  const label =
    typeof hint.label === "string" ? hint.label : hint.label.map((p) => p.value).join("");
  return `${hint.paddingLeft ? " " : ""}${label}${hint.paddingRight ? " " : ""}`;
}

export class Hint extends WidgetType {
  readonly text: string;
  constructor(text: string) {
    super();
    this.text = text;
  }
  override eq(other: Hint): boolean {
    return other.text === this.text;
  }
  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "pg-inlay-hint";
    span.textContent = this.text;
    // The same information is in hover, and Ctrl/Cmd+I reads it: not read twice.
    span.setAttribute("aria-hidden", "true");
    return span;
  }
}

export const setHints = StateEffect.define<DecorationSet>();

export const hintsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setHints)) return e.value;
    return value.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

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
      if (u.docChanged) this.schedule(500);
    }
    schedule(ms: number) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.refresh(), ms);
    }
    async refresh() {
      const lsp = LSPPlugin.get(this.view);
      if (!lsp?.client.serverCapabilities?.inlayHintProvider) return;
      const version = ++this.version;
      let answer: { hints: InlayHint[]; doc: Text };
      try {
        answer = await requestHints(lsp);
      } catch {
        return;
      }
      if (version !== this.version) return;
      // Positions are the synced document's; map them over what changed since.
      const { hints, doc: synced } = answer;
      const builder = new RangeSetBuilder<Decoration>();
      const placed = hints
        .map((h) => ({
          at: lsp.unsyncedChanges.mapPos(lsp.fromPosition(h.position, synced), 1),
          text: hintText(h),
        }))
        .filter((h) => h.at <= this.view.state.doc.length && h.text.trim() !== "")
        .sort((a, b) => a.at - b.at);
      for (const h of placed)
        builder.add(h.at, h.at, Decoration.widget({ widget: new Hint(h.text), side: 1 }));
      this.view.dispatch({ effects: setHints.of(builder.finish()) });
    }
    destroy() {
      clearTimeout(this.timer);
    }
  },
);

/** The editor's side: draws the server's hints. An editor adds it unless `disable` names `inlay-hints`. */
export const inlayHintsExtension = [hintsField, plugin];

/** The extension for `LSPClient`'s `extensions`: the capability (the editor adds its own side). */
export function inlayHints(): LSPClientExtension {
  return {
    clientCapabilities: { textDocument: { inlayHint: { dynamicRegistration: false } } },
  };
}
