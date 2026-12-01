/**
 * The repository's own site (site/, docs/plan.md D36) in three browsers,
 * under the strict page policy its _headers sets (the test server sends the
 * same): the home page's playgrounds run, every language has a page with its
 * examples, and nothing pushes a phone's screen sideways.
 *
 * Needs E2E_DOCS (the built site), which the `e2e` check and command set.
 */
import { expect, type Page, test } from "@playwright/test";
import { DOCS } from "./sites.ts";

test.skip(!process.env["E2E_DOCS"], "no site (E2E_DOCS)");

const violations = (page: Page) => {
  const found: string[] = [];
  page.on("console", (m) => {
    // Firefox notes that X-Frame-Options yields to frame-ancestors (D18): by design.
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      found.push(text);
  });
  return found;
};

test("the home page's JavaScript playground runs", async ({ page }) => {
  const found = violations(page);
  await page.goto(`${DOCS}/`);
  const js = page.locator('code-playground[language="javascript"]');
  await expect(js.locator(".pg-run")).toHaveText(/^Run \(JavaScript, [\d.]+ (kB|MB)\)$/);
  await js.locator(".pg-run").click();
  await expect(js.locator(".pg-output")).toContainText("Hello, playgrounds!", { timeout: 60_000 });
  expect(found, found.join("\n")).toEqual([]);
});

test("every language has a page of examples", async ({ page }) => {
  await page.goto(`${DOCS}/languages/`);
  const links = page.locator(".languages a");
  await expect(links).toHaveCount(12);
  for (const href of await links.evaluateAll((as) => as.map((a) => a.getAttribute("href")))) {
    await page.goto(`${DOCS}${href}`);
    await expect(page.locator("code-playground .pg-run").first()).toBeVisible();
  }
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 320, height: 640 } });
  test("nothing pushes the page sideways", async ({ page }) => {
    for (const path of ["/", "/languages/", "/languages/koka/", "/guide/", "/protocol/"]) {
      await page.goto(`${DOCS}${path}`);
      await expect(page.locator("main")).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, path).toBe(0);
    }
  });
});
