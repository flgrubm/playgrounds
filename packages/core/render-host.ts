/**
 * The page's side of the renderer frame (docs/plan.md D13): one visible
 * `<iframe sandbox="allow-scripts">` per item the page cannot draw itself.
 * The frame gets the renderer module and the item's data, and may tell the
 * page only its height and an item's action; both are checked.
 */
import { listening } from "../frame/messages.ts";
import { HTML_RENDERER } from "../frame/render.ts";
import { is, literal, number, object, optional, string, unknown } from "../protocol/schema.ts";

const height = object(
  { type: literal("height"), value: number({ minimum: 0, maximum: 4000 }) },
  { strict: true },
);
const action = object(
  { type: literal("action"), id: string({ maxLength: 64 }), args: optional(unknown()) },
  { strict: true },
);

/** The design tokens a renderer gets: the page's `--pg-*` custom properties, resolved. */
export const TOKENS = [
  "--pg-bg",
  "--pg-fg",
  "--pg-muted",
  "--pg-border",
  "--pg-code-bg",
  "--pg-accent",
  "--pg-error",
  "--pg-warning",
  "--pg-ok",
  "--pg-font",
  "--pg-font-mono",
  "--pg-radius",
] as const;

export function tokensOf(element: Element): Record<string, string> {
  const style = getComputedStyle(element);
  const out: Record<string, string> = {};
  for (const name of TOKENS) {
    // The site's token, else playground.css's default (`--pgd-*`).
    const value = (
      style.getPropertyValue(name) || style.getPropertyValue(name.replace("--pg-", "--pgd-"))
    ).trim();
    if (value) out[name] = value.slice(0, 200);
  }
  return out;
}

/** The built-in renderer of `text/html`, as a module. */
export const htmlRenderer = (): Blob => new Blob([HTML_RENDERER], { type: "text/javascript" });

/**
 * Draws one item in a renderer frame appended to `container`; returns a
 * function that removes it.
 */
export function renderInFrame(options: {
  container: HTMLElement;
  frameUrl: string;
  module: Blob;
  data: unknown;
  onAction?: (id: string, args?: unknown) => void;
  title?: string;
}): () => void {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.setAttribute("title", options.title ?? "Output");
  iframe.className = "pg-render-frame";
  iframe.src = options.frameUrl;
  let port: MessagePort | undefined;
  const onWindow = (event: MessageEvent) => {
    if (port || event.source !== iframe.contentWindow || !is(listening, event.data)) return;
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = (e: MessageEvent) => {
      if (is(height, e.data)) iframe.style.height = `${e.data.value}px`;
      else if (is(action, e.data)) options.onAction?.(e.data.id, e.data.args);
    };
    iframe.contentWindow?.postMessage({ type: "connect", protocol: 1 }, "*", [channel.port2]);
    port.postMessage({
      type: "render",
      module: options.module,
      data: options.data,
      tokens: tokensOf(options.container),
    });
  };
  window.addEventListener("message", onWindow);
  options.container.append(iframe);
  return () => {
    window.removeEventListener("message", onWindow);
    port?.close();
    iframe.remove();
  };
}
