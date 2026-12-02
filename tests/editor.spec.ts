/**
 * The editor in real browsers, under the page's strict policy (no inline
 * styles, scripts only from 'self'): CodeMirror in a shadow root, colours
 * from the package's grammar before activation, and diagnostics and Run from
 * its server after (docs/plan.md D9–D11).
 */
import { FULL } from "./sites.ts";
import { expect, test } from "@playwright/test";

const SITE = FULL;
const URI = "playground:///ed/main.echo";

test("highlights, shows the server's diagnostics, runs on Mod+Enter, and breaks no policy", async ({
  page,
}) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    // Firefox notes that X-Frame-Options yields to frame-ancestors (D18): by design.
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      violations.push(text);
  });
  await page.goto(`${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("echo"));
  await page.evaluate((uri) => window.harness.editor("echo", uri, 'echo "hi"\n!wrong'), URI);

  const editor = page.locator("#editor-echo");
  // Playwright's locators pierce open shadow roots.
  await expect(editor.locator(".pg-t-keyword").first()).toHaveText("echo");
  await expect(editor.locator(".pg-t-string, .pg-t-string-expression").first()).toHaveText('"hi"');
  await expect(editor.locator(".cm-lintRange-error")).toHaveCount(1);
  const underline = await editor
    .locator(".cm-lintRange-error")
    .evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(underline).toBe("none");

  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" fixed");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /wrong fixed/);

  expect(violations, violations.join("\n")).toEqual([]);
});

test("a server's Markdown is reduced to formatting and safe links", async ({ page }) => {
  await page.goto(`${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  const clean = (html: string) => page.evaluate((h) => window.harness.sanitize(h), html);

  expect(await clean('<p>a <em>b</em> <code class="x" style="color:red">c</code></p>')).toBe(
    "<p>a <em>b</em> <code>c</code></p>",
  );
  expect(await clean('<a href="https://example.org/" onclick="x()">l</a>')).toBe(
    '<a href="https://example.org/" rel="noopener noreferrer" target="_blank">l</a>',
  );
  for (const href of ["javascript:x()", " JaVaScRiPt:x()", "data:text/html,x", "//evil.test/", "x.html"])
    expect(await clean(`<a href="${href}">l</a>`)).toBe(
      '<a rel="noopener noreferrer" target="_blank">l</a>',
    );
  // Dropped with what they hold.
  for (const html of [
    "<script>x()</script>",
    '<img src="https://evil.test/x" onerror="x()">',
    "<svg><a href=\"https://evil.test/\">s</a></svg>",
    "<math><mi>x</mi></math>",
    '<video src="https://evil.test/v"></video>',
    '<form action="https://evil.test/"><input name="q"></form>',
    "<style>*{}</style>",
    "<iframe srcdoc=\"x\"></iframe>",
  ])
    expect(await clean(`<div>${html}</div>`)).toBe("<div></div>");
  // A raw-text parent must not let the next parse end an attribute early.
  expect(
    await clean('<noscript><p title="</noscript><img src=x onerror=x()>"></p></noscript>'),
  ).not.toMatch(/<img|<noscript/);
  // Unknown elements lose their markup and keep their text.
  expect(await clean("<custom-tag>kept <b>bold</b></custom-tag>")).toBe("kept <b>bold</b>");
  // Whatever comes out has no script, handler or style attribute when parsed again.
  const out = await clean('<b onmouseover="x()" style="a:b">x</b><a ping="https://evil.test/" href="#f">y</a>');
  expect(out).not.toMatch(/onmouseover|style=|ping=/);
});
