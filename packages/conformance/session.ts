/**
 * The kit's editor-feature checks again, through the host's language-server
 * session (docs/plan.md D85) instead of raw requests: a package must answer
 * the same way to both, while the session is built beside the editor's library
 * client. Each check is named `session <feature>`.
 */
import { LspConnection } from "../core/lsp-session.ts";
import type { Channel } from "../core/channel.ts";
import type { Manifest } from "../protocol/index.ts";
import type { KitOptions } from "./kit.ts";

type Note = (check: string, ok: boolean, message?: string) => void;

export async function checkSession(
  channel: Channel,
  serverCapabilities: unknown,
  manifest: Manifest,
  options: KitOptions,
  note: Note,
  label: string,
): Promise<void> {
  const wanted =
    options.diagnostic ||
    options.hover ||
    options.completion ||
    options.inlayHints ||
    options.signatureHelp ||
    options.definition;
  if (!wanted) return;
  const at = (check: string) => `${label}: session ${check}`;
  const patience = options.patienceMs ?? 60_000;
  // Ids of its own: the kit's client shares the connection.
  const connection = LspConnection.attach(channel, serverCapabilities, {
    idPrefix: "kit-session-",
    timeoutMs: patience,
  });
  const ext = manifest.extensions[0] ?? "";
  const open = (name: string, text: string) =>
    connection.open(
      `playground:///conformance/session-${name}${ext}`,
      manifest.languageId ?? manifest.id,
      text,
    );
  const run = async (check: string, body: () => Promise<string | undefined>) => {
    try {
      const problem = await body();
      note(at(check), problem === undefined, problem);
    } catch (error) {
      note(at(check), false, String(error));
    }
  };
  try {
    if (options.diagnostic) {
      const { text } = options.diagnostic;
      await run("diagnostics", async () => {
        const session = open("diagnostic", text);
        const settled = await session.diagnosticsSettled();
        return settled.items.length > 0 ? undefined : "none for an erroneous document";
      });
    }
    if (options.hover) {
      const { text, line, character, contains } = options.hover;
      await run("hover", async () => {
        const answer = await open("hover", text).hover({ line, character });
        const shown = (answer?.contents ?? []).map((c) => c.value).join("\n");
        return shown.includes(contains) ? undefined : `got ${JSON.stringify(shown)}`;
      });
    }
    if (options.completion) {
      const { text, line, character, label: wanted } = options.completion;
      await run("completion", async () => {
        const { items } = await open("completion", text).completion({ line, character });
        return items.some((i) => i.label === wanted)
          ? undefined
          : `${wanted} not among ${items.length} items`;
      });
    }
    if (options.inlayHints) {
      const { text, range, contains } = options.inlayHints;
      await run("inlay hints", async () => {
        const { hints } = await open("inlay-hints", text).inlayHints(range);
        return hints.some((h) => h.label.includes(contains))
          ? undefined
          : `${JSON.stringify(contains)} not among ${JSON.stringify(hints.map((h) => h.label))}`;
      });
    }
    if (options.signatureHelp) {
      const { text, line, character, contains } = options.signatureHelp;
      await run("signature help", async () => {
        const help = await open("signature-help", text).signatureHelp({ line, character });
        const labels = (help?.signatures ?? []).map((s) => s.label);
        return labels.some((l) => l.includes(contains))
          ? undefined
          : `${JSON.stringify(contains)} not among ${JSON.stringify(labels)}`;
      });
    }
    if (options.definition) {
      const { text, line, character, target } = options.definition;
      await run("definition", async () => {
        const [place] = await open("definition", text).definition({ line, character });
        if (!place) return "no place for the name";
        const start = place.range.start;
        return target === undefined ||
          (start.line === target.line &&
            (target.character === undefined || start.character === target.character))
          ? undefined
          : `starts at ${start.line}:${start.character}`;
      });
    }
  } finally {
    // Closes its own client only: the connection to the worker stays the kit's.
    connection.close();
  }
}
