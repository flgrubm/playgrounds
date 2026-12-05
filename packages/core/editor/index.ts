/**
 * The editor as a client of the language-server session (docs/plan.md D85):
 * one extension that links a view to a session and adds each feature the
 * session serves, unless `disable` names it. Built beside the library client
 * (`../editor.ts` picks one by the playground's `lsp` option).
 */
import type { Extension } from "@codemirror/state";
import type { LspSession } from "../lsp-session.ts";
import { actionsExtension } from "./actions.ts";
import { completionExtension } from "./completion.ts";
import { hoverExtension } from "./hover.ts";
import { linkPlugin, sessionSetup } from "./link.ts";
import { signatureExtension } from "./signature.ts";
import { hintsExtension, tokensExtension } from "./tokens.ts";

export { hoverTextAtCursor } from "./hover.ts";
export { linkOf, offsetOf, positionOf } from "./link.ts";

/** The features `disable` may name that the session's extensions draw. */
export type SessionFeature =
  | "semantic-tokens"
  | "signature-help"
  | "inlay-hints"
  | "completion"
  | "hover";

/** The extensions of an editor whose document the session owns; `codeStart` is where the reader's code begins. */
export function sessionExtensions(
  session: LspSession,
  codeStart: number,
  disable: ReadonlySet<string>,
): Extension {
  return [
    sessionSetup.of({ session, codeStart }),
    linkPlugin,
    disable.has("completion") ? [] : completionExtension,
    disable.has("hover") ? [] : hoverExtension,
    actionsExtension,
    disable.has("signature-help") ? [] : signatureExtension,
    disable.has("semantic-tokens") ? [] : tokensExtension,
    disable.has("inlay-hints") ? [] : hintsExtension,
  ];
}
