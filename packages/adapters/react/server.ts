// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `code-playgrounds/react/server` (docs/plan.md D87): the static view as a
 * server component. Pass it as the children of `<Playground>`: the code reaches
 * the page as HTML and none of it as JavaScript.
 *
 *   <Playground language="python"><StaticCode language="python" code={src} /></Playground>
 *
 * `html` is the code already highlighted (what `renderStatic` or `highlight()`
 * returns, spans of the `pg-t-*` classes); it must be text the build made, never
 * a reader's. The element reads the text of the `<code>`, so the plain `code` stays
 * the program either way.
 */
import { createElement, type ReactElement } from "react";

export interface StaticCodeProps {
  /** The language package's name; it becomes the `language-x` class the element reads. */
  language: string;
  /** The program. */
  code: string;
  /** The program as highlighted HTML (trusted, from the build); the text must equal `code`. */
  html?: string;
  className?: string;
}

export function StaticCode(props: StaticCodeProps): ReactElement {
  const code =
    props.html === undefined
      ? createElement("code", { className: `language-${props.language}` }, props.code)
      : createElement("code", {
          className: `language-${props.language}`,
          dangerouslySetInnerHTML: { __html: props.html },
        });
  return createElement("pre", props.className ? { className: props.className } : null, code);
}
