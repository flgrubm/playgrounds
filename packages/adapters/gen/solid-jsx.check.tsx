// Type check only (`tsc`): the bare elements are known to Solid's JSX, with their attributes.
import "../../element/generated/solid.d.ts";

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
