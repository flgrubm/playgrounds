/**
 * Registers the three elements as small shells (docs/plan.md D69). Each loads
 * its implementation with its first instance; the editor loads when one is
 * first needed.
 *
 *   <script type="module" src="/playgrounds/element/define.js"></script>
 *
 * Also exports `configure()`, `addStyleSheet()` and `setDefaultStyles()`, so a
 * page without a bundler has them from the file it already loads:
 *
 *   import { addStyleSheet } from "/playgrounds/element/define.js";
 *
 * The style registry is global (docs/plan.md D76), so a bundled copy of the
 * library on the same page shares it.
 */
export { configure } from "../core/config.ts";
export { addStyleSheet, setDefaultStyles } from "../core/styles.ts";
import { defineOnce } from "./shell.ts";
import { CodePlayground, CodePlaygroundItems, CodePlaygroundOutput } from "./shells.ts";

defineOnce("code-playground", CodePlayground);
defineOnce("code-playground-output", CodePlaygroundOutput);
defineOnce("code-playground-items", CodePlaygroundItems);

// `data-upgrade` on the script that loads this file: wrap the page's plain code blocks (D80).
for (const script of document.querySelectorAll<HTMLScriptElement>("script[data-upgrade]"))
  if (script.src === import.meta.url)
    void import("./upgrade.ts").then((m) =>
      m.upgrade(script.getAttribute("data-upgrade")?.trim() || undefined),
    );
