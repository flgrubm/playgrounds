/**
 * Flushing the editor's changes before an output runs, without loading the
 * LSP client: this module imports its type only, so a page that has not
 * activated anything does not download the client (O11).
 */
import type { LSPClient } from "@codemirror/lsp-client";

/**
 * Sends the editor's pending changes and resolves once they are on the
 * connection. `LSPClient.sync()` queues each notification behind
 * `initializing.then(…)`, a microtask later; awaiting `initializing` after it
 * runs our continuation after theirs. Call before `engine.produce`, so the
 * worker has the text the reader sees.
 */
export async function flush(client: LSPClient): Promise<void> {
  client.sync();
  await client.initializing;
}
