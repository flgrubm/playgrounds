/**
 * An engine's language-server client for the editor: one `LSPClient` per
 * engine, shared by every playground of that language on the page (each
 * editor takes `client.plugin(uri)`). It advertises the item kinds this host
 * renders (docs/protocol.md §4.1), and sanitises the server's Markdown.
 */
import { LSPClient, languageServerExtensions } from "@codemirror/lsp-client";
import { KINDS, PROTOCOL_VERSION } from "../protocol/index.ts";
import type { Engine } from "./engine.ts";

/**
 * HTML from a server's Markdown, made safe for the page and its policy: no
 * scripts, frames, forms, styles or embedded objects; no event handlers or
 * `style` attributes; links only to http(s) and fragments. A package's
 * server is untrusted: a reader's program can make it say anything.
 */
export function sanitize(html: string): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content;
  for (const el of root.querySelectorAll(
    "script, style, iframe, frame, object, embed, link, meta, base, form, input, button, textarea, select, svg, math, template",
  ))
    el.remove();
  for (const el of root.querySelectorAll("*")) {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim();
      const unsafeUrl =
        (name === "href" || name === "src" || name === "xlink:href" || name === "action") &&
        !/^(https?:|#)/i.test(value);
      if (name.startsWith("on") || name === "style" || name === "srcset" || unsafeUrl)
        el.removeAttribute(attr.name);
    }
    if (el.tagName === "A") {
      el.setAttribute("rel", "noopener noreferrer");
      el.setAttribute("target", "_blank");
    }
    if (el.tagName === "IMG") el.remove();
  }
  return template.innerHTML;
}

/** A client on the engine's connection; call after `engine.activate()`. */
export function languageClient(engine: Engine, options: { timeoutMs?: number } = {}): LSPClient {
  return new LSPClient({
    timeout: options.timeoutMs ?? 30_000,
    sanitizeHTML: sanitize,
    extensions: [
      ...languageServerExtensions(),
      {
        clientCapabilities: {
          experimental: { playground: { version: PROTOCOL_VERSION, kinds: Object.keys(KINDS) } },
        },
      },
    ],
  }).connect(engine.channel);
}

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
