/**
 * The session's keyed actions in the editor (docs/plan.md D85): jump to
 * definition (F12) and format the document (Shift+Alt+F), as the library
 * client's keymaps did. Edits apply as the reader's own typing, and only to
 * the reader's code: one that reaches into hidden code (setup, prelude)
 * refuses the whole.
 */
import { EditorSelection } from "@codemirror/state";
import { type EditorView, keymap } from "@codemirror/view";
import { codeChanges } from "../queries/edits.ts";
import type { TextEdit } from "../queries/shape.ts";
import { linkOf, positionOf, sessionSetup } from "./link.ts";

/** Applies `edits` (against the document the server heard) as the reader's change; whether it did. */
export function applyEdits(view: EditorView, edits: readonly TextEdit[]): boolean {
  const setup = view.state.facet(sessionSetup);
  if (!setup || view.state.readOnly) return false;
  const changes = codeChanges(view.state.doc.toString(), setup.codeStart, edits);
  if (!changes) return false;
  if (changes.length === 0) return true;
  view.dispatch({
    changes: changes.map((c) => ({
      from: c.from + setup.codeStart,
      to: c.to + setup.codeStart,
      insert: c.insert,
    })),
    userEvent: "input.format",
  });
  return true;
}

async function definition(view: EditorView): Promise<void> {
  const link = linkOf(view);
  if (!link?.session.capabilities.definition) return;
  const version = link.sync();
  const found = await link.session
    .definition(positionOf(view.state.doc, view.state.selection.main.head))
    .catch(() => []);
  const here = found.find((l) => l.uri === link.session.uri);
  const at = here ? link.place(version, here.range.start, 1) : null;
  if (at === null || at > view.state.doc.length) return;
  view.dispatch({ selection: EditorSelection.cursor(at), scrollIntoView: true });
  view.focus();
}

async function format(view: EditorView): Promise<void> {
  const link = linkOf(view);
  if (!link) return;
  link.sync();
  const answer = await link.session.format().catch(() => null);
  // Typing since the request makes its edits stale.
  if (!answer || !link.session.isCurrent(answer.version)) return;
  if (link.session.text !== view.state.doc.toString()) return;
  applyEdits(view, answer.edits);
}

export const actionsExtension = keymap.of([
  {
    key: "F12",
    run: (view) => {
      void definition(view);
      return true;
    },
    preventDefault: true,
  },
  {
    key: "Shift-Alt-f",
    run: (view) => {
      void format(view);
      return true;
    },
    preventDefault: true,
  },
]);
