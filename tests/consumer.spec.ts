/**
 * A consuming site in three browsers (docs/plan.md D35): the Astro site of
 * tests/consumer, built against the npm package `playgrounds` from the store
 * (modules/consumer.nix), under its own strict policy (a meta element with
 * hashes) and with `X-Frame-Options: DENY` on every response. Its Solid
 * island hydrates and runs; its Markdown fence's element runs.
 *
 * Needs E2E_CONSUMER (the built site), which the `e2e` check and command set.
 */
import { expect, test } from "@playwright/test";
import { SITE } from "./sites.ts";

test.skip(!process.env["E2E_CONSUMER"], "no consuming site (E2E_CONSUMER)");

const violations = (page: import("@playwright/test").Page) => {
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

test("a Solid island hydrates, runs, and takes its props", async ({ page }) => {
  const found = violations(page);
  await page.goto(`${SITE}/`);
  const island = page.locator("astro-island").first();
  await expect(island.locator(".pg-run")).toHaveText(/^Run \(Echo, \d+ (B|kB)\)$/);
  // keymap="vim" reached the editor.
  await expect(island.locator(".cm-fat-cursor, .cm-vimMode").first()).toBeAttached();
  await island.locator(".pg-run").click();
  await expect(island.locator(".pg-output")).toContainText('echo "island"');
  expect(found, found.join("\n")).toEqual([]);
});

test("a second island on the page runs too", async ({ page }) => {
  const found = violations(page);
  await page.goto(`${SITE}/`);
  const island = page.locator("astro-island").nth(1);
  await expect(island.locator(".pg-run")).toHaveText(/^Run \(Echo, \d+ (B|kB)\)$/);
  await island.locator(".pg-run").click();
  await expect(island.locator(".pg-output")).toContainText('echo "second"');
  // One playground per island: a render over the server's HTML would leave two.
  await expect(island.locator(".pg")).toHaveCount(1);
  expect(found, found.join("\n")).toEqual([]);
});

test("a Markdown fence becomes a playground that runs", async ({ page }) => {
  const found = violations(page);
  await page.goto(`${SITE}/fence/`);
  const element = page.locator("code-playground").first();
  await expect(element.locator(".pg-run")).toBeVisible();
  await element.locator(".pg-run").click();
  await expect(element.locator(".pg-output")).toContainText('echo "fence"');
  expect(found, found.join("\n")).toEqual([]);
});

test("a precompute fence shows outputs computed when the site was built", async ({ page }) => {
  const found = violations(page);
  await page.goto(`${SITE}/fence/`);
  const element = page.locator("code-playground").nth(1);
  await expect(element.locator(".pg-output")).toContainText('echo "computed at build time"');
  expect(await page.locator("iframe").count()).toBe(0);
  expect(found, found.join("\n")).toEqual([]);
});
