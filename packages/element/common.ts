/// <reference types="vite/client" />
/**
 * What the three element implementations share (docs/plan.md D69): the
 * constructed stylesheet, events on the host, `playground-render`, and states
 * for CSS (`:state(name)`).
 */
import css from "../solid/playground.css?raw";

let sheet: CSSStyleSheet | undefined;

/** The stylesheet every shadow root adopts: no `<style>` element, so no page policy is involved. */
export function stylesheet(): CSSStyleSheet {
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
  }
  return sheet;
}

/** A bubbling, composed event on the host. */
export function fire(host: HTMLElement, type: string, detail: unknown): void {
  host.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

/**
 * Fires `playground-render` on the host after a draw changed the size of
 * `target`. The first size is reported too: a page that sizes a frame to it
 * hears of it.
 */
export function watchSize(host: HTMLElement, target: Element): () => void {
  if (typeof ResizeObserver === "undefined") return () => {};
  let last = "";
  const observer = new ResizeObserver(() => {
    const box = target.getBoundingClientRect();
    const size = `${Math.round(box.width)}x${Math.round(box.height)}`;
    if (size === last) return;
    last = size;
    fire(host, "playground-render", { width: box.width, height: box.height });
  });
  observer.observe(target);
  return () => observer.disconnect();
}

/** Sets exactly these states on an element (a `CustomStateSet`, where the browser has one). */
export function setStates(states: Set<string> | undefined, wanted: Iterable<string>): void {
  if (!states) return;
  const next = new Set(wanted);
  for (const state of [...states]) if (!next.has(state)) states.delete(state);
  for (const state of next) states.add(state);
}

/** The words of an attribute: `"run lines"` is `["run", "lines"]`. */
export function words(value: string | null | undefined): string[] {
  return (value ?? "").trim().split(/\s+/).filter(Boolean);
}
