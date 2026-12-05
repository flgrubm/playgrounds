// SPDX-License-Identifier: MIT OR Apache-2.0
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { Playground, PlaygroundItems, PlaygroundOutput } from "./index.ts";
import { StaticCode } from "./server.ts";

describe("the React wrappers, rendered on a server (docs/plan.md D87)", () => {
  test("the element, its attributes and the code as the static view", () => {
    const html = renderToString(
      createElement(Playground, {
        language: "python",
        code: "print(1 < 2)",
        readOnly: true,
        storageKey: "k",
        className: "lesson",
        "data-x": "1",
      }),
    );
    expect(html).toContain("<code-playground");
    expect(html).toContain('language="python"');
    expect(html).toContain('readonly=""');
    expect(html).toContain('storage-key="k"');
    expect(html).toContain('class="lesson"');
    expect(html).toContain('data-x="1"');
    expect(html).toContain('<pre><code class="language-python">print(1 &lt; 2)</code></pre>');
  });

  test("setup, prelude, tests and examples are template children, escaped", () => {
    const html = renderToString(
      createElement(Playground, {
        language: "x",
        code: "a",
        setup: "s <b>",
        prelude: "p",
        tests: "t",
        examples: [{ id: "e1", label: "One", code: "1 & 2" }],
      }),
    );
    expect(html).toContain('<template data-setup="">s &lt;b&gt;</template>');
    expect(html).toContain('<template data-prelude="">p</template>');
    expect(html).toContain('<template data-tests="">t</template>');
    expect(html).toContain('data-id="e1"');
    expect(html).toContain('data-label="One"');
    expect(html).toContain("1 &amp; 2</template>");
  });

  test("children replace the code's static view; StaticCode is a server component's markup", () => {
    const html = renderToString(
      createElement(
        Playground,
        { language: "python", code: "plain" },
        createElement(StaticCode, {
          language: "python",
          code: "x = 1",
          html: "<span>x</span> = 1",
        }),
      ),
    );
    expect(html).toContain('<code class="language-python"><span>x</span> = 1</code>');
    expect(html).not.toContain("plain");
  });

  test("event handlers and object props are not rendered", () => {
    const html = renderToString(
      createElement(Playground, {
        language: "x",
        onCodeChange: () => {},
        onState: () => {},
        messages: { run: "Go" },
      }),
    );
    expect(html).not.toContain("onCodeChange");
    expect(html).not.toContain("messages");
    expect(html).not.toContain("Go");
  });

  test("the output and items elements", () => {
    expect(
      renderToString(
        createElement(PlaygroundOutput, { htmlFor: "p", output: "run", controls: true }),
      ),
    ).toBe('<code-playground-output for="p" output="run" controls=""></code-playground-output>');
    expect(renderToString(createElement(PlaygroundItems, { language: "python" }))).toBe(
      '<code-playground-items language="python"></code-playground-items>',
    );
  });
});
