/**
 * `<code-playground>` on a page under the strict policy: the static code
 * before activation, a Run button that names the download, one engine (one
 * frame) shared by two playgrounds, outputs, and the second editor's
 * diagnostics once the first activated the language.
 */
import { expect, test } from "@playwright/test";

const SITE = "http://127.0.0.1:4310";

test("two playgrounds share one engine, and break no policy", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      violations.push(text);
  });
  await page.goto(`${SITE}/element.html`);
  const first = page.locator("#first");
  const second = page.locator("#second");

  // Before activation: highlighted code, a Run button with the download, no frame.
  await expect(first.locator(".pg-t-keyword").first()).toHaveText("echo");
  await expect(first.locator(".pg-run")).toHaveText(/^Run \(Echo, \d+ (B|kB)\)$/);
  expect(await page.locator("iframe").count()).toBe(0);

  await first.locator(".pg-run").click();
  await expect(first.locator(".pg-output")).toContainText('hello, echo "one"');
  await expect(first.locator(".pg-run")).toHaveText("Run");
  expect(await page.locator("iframe").count()).toBe(1);

  // The second shares the engine: no download, and its editor gets diagnostics.
  await expect(second.locator(".pg-run")).toHaveText("Run");
  await expect(second.locator(".cm-lintRange-error")).toHaveCount(1);
  await second.locator(".pg-run").click();
  await expect(second.locator(".pg-output")).toContainText('echo "two"\n!wrong');
  expect(await page.locator("iframe").count()).toBe(1);

  // The other output, as a table.
  await second.locator(".pg-tab", { hasText: "Lines" }).click();
  await expect(second.locator(".pg-item-table td").first()).toHaveText('echo "two"');

  expect(violations, violations.join("\n")).toEqual([]);
});
