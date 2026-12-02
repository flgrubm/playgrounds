/**
 * The playground on a phone's width (320 CSS px, the narrowest common
 * viewport), on a page with a viewport meta: nothing pushes the page
 * sideways, long code scrolls inside the editor, the toolbar and the tabs
 * wrap instead of squeezing their labels, every control is at least 24 px
 * square (WCAG 2.2, 2.5.8) and 44 px tall with a coarse pointer, and code
 * is 16 px there (smaller text makes iOS zoom in on focus).
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { FULL } from "./sites.ts";

test.skip(
  !existsSync(
    join(process.env["E2E_DIR"] ?? ".cache/e2e", "packages", "lambda-template", "manifest.json"),
  ),
  "the λ-calculus template package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);
test.use({ viewport: { width: 320, height: 640 } });

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Lines a button's label takes. */
const lines = (control: Locator) =>
  control.evaluate((e) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
  });

test("fits a 320 px screen before and after a run, with every output open", async ({ page }) => {
  await page.goto(`${FULL}/narrow.html`);
  const echo = page.locator("#echo");
  const lambda = page.locator("#lambda");
  await expect(lambda.locator(".pg-run")).toBeVisible();
  expect(await overflow(page)).toBe(0);
  for (const run of await page.locator(".pg-run").all()) expect(await lines(run)).toBe(1);

  // A line far wider than the screen scrolls inside the editor.
  await echo.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(` ${"wide ".repeat(40)}`);
  expect(await overflow(page)).toBe(0);

  await lambda.locator(".pg-run").click();
  await expect(lambda.locator(".pg-output")).toContainText("λ");
  for (const tab of await lambda.locator(".pg-tab").all()) {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await page.waitForTimeout(300);
    expect(await overflow(page), (await tab.textContent()) ?? "").toBe(0);
    expect(await lines(tab)).toBe(1);
  }
  // The graph's labels are at least three quarters of their size: it scrolls if it must.
  const graph = lambda.locator("svg.pg-item-graph");
  const scale = await graph.evaluate(
    (svg) => svg.getBoundingClientRect().width / (svg as SVGSVGElement).viewBox.baseVal.width,
  );
  expect(scale).toBeGreaterThanOrEqual(0.75);

  for (const control of await page.locator("button").all()) {
    if (!(await control.isVisible())) continue;
    const box = await control.boundingBox();
    const name = (await control.textContent()) ?? "";
    expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(24);
    expect(box?.width ?? 0, name).toBeGreaterThanOrEqual(24);
  }
});

test.describe("with a coarse pointer", () => {
  test.use({ hasTouch: true });
  test("controls are 44 px tall and code is 16 px", async ({ page, browserName }) => {
    test.skip(browserName === "firefox", "Playwright's Firefox does not emulate touch");
    await page.goto(`${FULL}/narrow.html`);
    await expect(page.locator("#echo .pg-run")).toBeVisible();
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
    for (const control of await page.locator("button").all())
      expect((await control.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    const size = await page
      .locator("#echo .cm-content")
      .evaluate((e) => Number.parseFloat(getComputedStyle(e).fontSize));
    expect(size).toBeGreaterThanOrEqual(16);
  });
});
