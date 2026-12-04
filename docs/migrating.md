# Migrating to the new elements

The old names below still work for one release. Each warns once in the console; remove it
before the next release.

| Before | Now |
|---|---|
| `<script src=".../element/code-playground.js">` | `.../element/define.js` (the old file still defines the elements and re-exports the entries) |
| `outputs="…"` on `<code-playground>` | `tabs="…"` |
| `storage="browser"` | `storage="indexeddb"` |
| `id="x"` as the share name | `share="x"` (`id` is an ordinary id) |
| `el.seed(output, items)` | `el.seed(snapshot)`, a snapshot from `output(id)` or a build |
| `el.run(output, args)` | `el.run(output, { args })` |

Removed without a replacement of the same name:

| Before | Now |
|---|---|
| `playground-ready` event | `state.editor === "ready"` (the `playground-state` event, or `playground(page).ready()` in tests) |
| `data-status`, `data-output` on the host | the same attributes on the pane inside the shadow root; CSS states `:state(running)`, `:state(stale)`, … on the host |
| `el.items()`, `el.status()`, `el.declaredOutputs()` | `el.output(id)` (a snapshot with `items` and `status`), `el.outputs` |
| `run` event detail `trigger: "user"` | `by` and `trigger` of the run |
| `data-theme` on an ancestor | `color-scheme` (`light dark` follows the system); see [styling.md](styling.md) |
| `playgrounds/core/*` imports | `code-playgrounds/core`, `code-playgrounds/element`, `code-playgrounds/highlight`, `code-playgrounds/items` |
| imports from `playgrounds/*` (the npm package's former name) | `code-playgrounds/*`; the `playgrounds` command keeps its name |
| graph SVG in item events | `graphSvg(item)` from `code-playgrounds/items` |

What a page does before the element's code has loaded is unchanged in kind: attributes and
properties work at once, `run()` and the like return a promise that waits, and `mark()`,
`seed()` and `stop()` run when the code arrives. [elements.md](elements.md) lists every member.
