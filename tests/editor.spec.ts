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
