/**
 * Registers the three elements as small shells (docs/plan.md D69). Each loads
 * its implementation with its first instance; the editor loads when one is
 * first needed.
 *
 *   <script type="module" src="/playgrounds/element/define.js"></script>
 */
import { defineOnce } from "./shell.ts";
import { CodePlayground, CodePlaygroundItems, CodePlaygroundOutput } from "./shells.ts";

defineOnce("code-playground", CodePlayground);
defineOnce("code-playground-output", CodePlaygroundOutput);
defineOnce("code-playground-items", CodePlaygroundItems);
