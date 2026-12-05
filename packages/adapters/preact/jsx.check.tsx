// SPDX-License-Identifier: MIT OR Apache-2.0
/** @jsxImportSource preact */
// Type check only (`tsc`): the bare elements are known to Preact's JSX, with their attributes.
import "./generated/jsx.ts";

export const accepted = (
  <>
    <code-playground language="python" readonly storage-key="k" />
    <code-playground-output for="p" output="run" controls />
    <code-playground-items language="python" />
  </>
);

// @ts-expect-error: `language` is text
export const wrong = <code-playground language={1} />;
// @ts-expect-error: not an element of this package
export const unknown = <code-playground-nothing />;
