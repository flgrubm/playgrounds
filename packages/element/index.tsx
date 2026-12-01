/// <reference types="vite/client" />
/**
 * `<code-playground>`: the Solid UI as a custom element, Solid bundled
 * inside, for any page (docs/plan.md D10–D11).
 *
 *   <script type="module" src="/playgrounds/element/code-playground.js"></script>
 *   <code-playground language="ocaml">let x = 1</code-playground>
 *
 * Attributes: `language` (a package id or alias), `base` (where the
 * packages are; default `/playgrounds/`), `label` (the editor's accessible
 * name), `readonly`, `keymap="vim"` (Vim's key bindings, loaded on first
 * use; changing the attribute switches them), and `storage="browser"`, which
 * keeps the reader's edits in this browser under the page's path and the
 * element's `id`. The `id` also names it in share links (`#pg.<id>=…`), which
 * pre-fill it. The code is the element's text, so it shows before the script
 * runs and without it. The UI lives in a shadow root with a
 * constructed stylesheet, so no page policy is involved; restyle it with
 * `--pg-*` custom properties and `::part(toolbar|run|reset|editor|tabs|tab|output)`.
 */
import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import type { Keymap } from "../core/editor.ts";
import { Registry } from "../core/registry.ts";
import { browserStorage } from "../core/storage.ts";
import css from "../solid/playground.css?raw";
import { Playground } from "../solid/Playground.tsx";

const registries = new Map<string, Registry>();
function registryFor(base: string): Registry {
  const url = new URL(base, location.href).href;
  let r = registries.get(url);
  if (!r) {
    r = new Registry(url);
    registries.set(url, r);
  }
  return r;
}

let sheet: CSSStyleSheet | undefined;
function stylesheet(): CSSStyleSheet {
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
  }
  return sheet;
}

/** Code as written inside the element: common indentation and blank edges removed. */
export function dedent(text: string): string {
  const lines = text
    .replace(/^\s*\n/, "")
    .replace(/\n\s*$/, "")
    .split("\n");
  const indents = lines.filter((l) => l.trim()).map((l) => /^[ \t]*/.exec(l)?.[0].length ?? 0);
  const common = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(common)).join("\n");
}

export class CodePlayground extends HTMLElement {
  #dispose: (() => void) | undefined;
  readonly #keymap = createSignal<Keymap>("default");

  static readonly observedAttributes = ["keymap"];

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    if (name === "keymap") this.#keymap[1](value === "vim" ? "vim" : "default");
  }

  connectedCallback(): void {
    if (this.#dispose) return;
    const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [stylesheet()];
    const mount = document.createElement("div");
    root.replaceChildren(mount);
    const code = dedent(this.textContent ?? "");
    const language = this.getAttribute("language") ?? "";
    const registry = registryFor(this.getAttribute("base") ?? "/playgrounds/");
    const label = this.getAttribute("label") ?? undefined;
    const readOnly = this.hasAttribute("readonly");
    const id = this.id || undefined;
    const storage = this.getAttribute("storage") === "browser" && id ? browserStorage() : undefined;
    this.#dispose = render(
      () => (
        <Playground
          language={language}
          code={code}
          registry={registry}
          {...(label ? { label } : {})}
          readOnly={readOnly}
          keymap={this.#keymap[0]()}
          {...(storage && id ? { storage, storageKey: `${location.pathname}#${id}` } : {})}
          {...(id ? { shareId: id } : {})}
        />
      ),
      mount,
    );
  }

  disconnectedCallback(): void {
    this.#dispose?.();
    this.#dispose = undefined;
    this.shadowRoot?.replaceChildren();
  }
}

if (!customElements.get("code-playground"))
  customElements.define("code-playground", CodePlayground);
