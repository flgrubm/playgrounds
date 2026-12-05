/**
 * The elements in other languages (docs/plan.md D81): the page's `lang`, an
 * ancestor's, a catalogue fetched from the built directory (German, a few
 * texts) and a pseudo right-to-left one, a page that switches language, and an
 * element's own `messages`. Under the strict policy: a catalogue is read as
 * data, so nothing breaks it.
 */
import { expect, test } from "@playwright/test";
import { FULL } from "./sites.ts";

test("English by default, German from an ancestor's lang, fetched from the directory", async ({
  page,
}) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    if (/Content.Security.Policy|Refused to/i.test(m.text())) violations.push(m.text());
  });
  const asked: string[] = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await page.goto(`${FULL}/i18n.html`);

  await expect(page.locator("#page .pg-run")).toHaveText(/^Run \(Echo, \d+ [kK]?B\)$/);
  await expect(page.locator("#page .pg-reset")).toHaveText("Reset");

  await expect(page.locator("#de .pg-run")).toHaveText(/^Ausführen \(Echo, \d+ [kK]?B\)$/);
  await expect(page.locator("#de .pg-reset")).toHaveText("Zurücksetzen");
  // A key the catalogue lacks is English.
  await expect(page.locator("#de .pg-language")).toHaveText("Echo");
  expect(asked).toContain("/messages/de.js");
  expect(asked).not.toContain("/messages/fr.js");
  expect(violations, violations.join("\n")).toEqual([]);

  // The result of a run speaks German too.
  await page.locator("#de .pg-run").click();
  await expect(page.locator("#de .pg-run")).toHaveText("Ausführen");
  await expect(page.locator("#de .pg-output")).toContainText('hello, echo "de"');
});

test("the element's own lang wins; a language with no catalogue is English", async ({ page }) => {
  await page.goto(`${FULL}/i18n.html`);
  await expect(page.locator("#own .pg-run")).toHaveText(/^Run \(Echo, \d+ [kK]?B\)$/);
  await page.locator("#own").evaluate((el) => el.setAttribute("lang", "de"));
  await expect(page.locator("#own .pg-run")).toHaveText(/^Ausführen \(Echo,/);
  await page.locator("#own").evaluate((el) => el.removeAttribute("lang"));
  await expect(page.locator("#own .pg-run")).toHaveText(/^Run \(Echo,/);
});

test("a page that switches <html lang> re-renders its playgrounds", async ({ page }) => {
  await page.goto(`${FULL}/i18n.html`);
  await expect(page.locator("#page .pg-reset")).toHaveText("Reset");
  await page.evaluate(() => document.documentElement.setAttribute("lang", "de"));
  await expect(page.locator("#page .pg-reset")).toHaveText("Zurücksetzen");
  await page.evaluate(() => document.documentElement.setAttribute("lang", "en"));
  await expect(page.locator("#page .pg-reset")).toHaveText("Reset");
});

test("never the browser's language", async ({ browser }) => {
  const context = await browser.newContext({ locale: "de-DE" });
  const page = await context.newPage();
  await page.goto(`${FULL}/i18n.html`);
  await expect(page.locator("#page .pg-reset")).toHaveText("Reset");
  await context.close();
});

test("an element's messages override texts for itself", async ({ page }) => {
  await page.goto(`${FULL}/i18n.html`);
  await expect(page.locator("#page .pg-reset")).toHaveText("Reset");
  await page.locator("#page").evaluate((el) => {
    (el as unknown as { messages: unknown }).messages = { reset: "Start over", stop: 7 };
  });
  await expect(page.locator("#page .pg-reset")).toHaveText("Start over");
  // Another element is not touched, and a value that is no text is dropped.
  await expect(page.locator("#own .pg-reset")).toHaveText("Reset");
  expect(
    await page.locator("#page").evaluate((el) => (el as unknown as { messages: unknown }).messages),
  ).toEqual({ reset: "Start over" });
  await page.locator("#page").evaluate((el) => {
    (el as unknown as { messages: unknown }).messages = null;
  });
  await expect(page.locator("#page .pg-reset")).toHaveText("Reset");
});

test("right to left: the chrome follows dir, the code stays left to right", async ({ page }) => {
  await page.goto(`${FULL}/i18n.html`);
  const ar = page.locator("#ar");
  // The pseudo catalogue writes the English texts in Arabic letters.
  await expect(ar.locator(".pg-reset")).toHaveText(/^\p{Script=Arabic}+$/u);
  const direction = (selector: string) =>
    ar
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).direction);
  expect(await direction(".pg-toolbar")).toBe("rtl");
  await expect(ar.locator(".cm-content")).toBeVisible();
  expect(await direction(".pg-editor")).toBe("ltr");
  // The toolbar is mirrored: the first item (the language) is at the right of the last (Reset).
  const language = await ar.locator(".pg-language").boundingBox();
  const reset = await ar.locator(".pg-reset").boundingBox();
  expect(language && reset && language.x > reset.x).toBe(true);
  // The same toolbar in a left-to-right page is the other way round.
  const english = page.locator("#page");
  const l = await english.locator(".pg-language").boundingBox();
  const r = await english.locator(".pg-reset").boundingBox();
  expect(l && r && l.x < r.x).toBe(true);
});

test("a screen reader hears the status in the page's language", async ({ page }) => {
  await page.goto(`${FULL}/i18n.html`);
  await page.locator("#de .pg-run").click();
  await expect(page.locator("#de [role=status]").first()).toHaveText("Fertig.");
  await page.locator("#page .pg-run").click();
  await expect(page.locator("#page [role=status]").first()).toHaveText("Finished.");
});
