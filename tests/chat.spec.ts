/**
 * A chat's code block (docs/plan.md D65): the editor alone (`chrome="none"`),
 * run and stopped by the page, its outputs drawn by `<code-playground-items>`
 * with working buttons, static code coloured by `highlight()` with the
 * editor's classes, the editor's geometry set by tokens, and items as
 * Markdown.
 */
import { expect, test } from "@playwright/test";
import { FULL } from "./sites.ts";

declare global {
  interface Window {
    chat: { events: { output: string; items: unknown[]; final: boolean }[] };
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto(`${FULL}/chat.html`);
  await page.evaluate(() => {
    window.chat = { events: [] };
    for (const id of ["echo", "proof"])
      document.getElementById(id)?.addEventListener("playground-items", (e) => {
        const detail = (e as CustomEvent).detail as {
          output: string;
          items: unknown[];
          final: boolean;
        };
        window.chat.events.push(detail);
        // The page keeps the items and draws them itself, as a chat's tabs do.
        if (id === "proof" && detail.output === "steps") {
          const list = document.getElementById("steps") as HTMLElement & { items: unknown[] };
          list.items = detail.items;
        }
      });
  });
});

test("the editor alone: no toolbar, tabs or outputs, and run() still works", async ({ page }) => {
  const echo = page.locator("#echo");
  await expect(echo.locator(".cm-content")).toContainText('echo "chat"');
  await expect(echo.locator(".pg-toolbar, .pg-tabs, .pg-output")).toHaveCount(0);
  await expect(echo.locator(".pg-sr[role=status]")).toHaveCount(1);
  await page.evaluate(() =>
    (document.getElementById("echo") as HTMLElement & { run(): Promise<void> }).run(),
  );
  expect(
    await page.evaluate(() =>
      JSON.stringify(window.chat.events.filter((e) => e.final && e.output === "run")),
    ),
  ).toContain("chat");
});

test("items drawn outside the element, with buttons that act through its playground", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.evaluate(() =>
    (document.getElementById("proof") as HTMLElement & { run(o: string): Promise<void> }).run(
      "steps",
    ),
  );
  const steps = page.locator("#steps");
  await expect(steps.locator(".pg-item-tree")).toBeVisible();
  const apply = steps.getByRole("button", { name: /^∧R/ });
  await expect(apply).toBeEnabled();
  await apply.click();
  // The playground answered the button; its event brought two goals, drawn here.
  await expect(steps.locator(".pg-item-text").filter({ hasText: /^goal/ })).toHaveCount(2);
});

test("highlight() colours static code with the editor's classes, and loads no engine", async ({
  page,
}) => {
  const html = await page.evaluate(async () => {
    const element = (await import("/element/code-playground.js" as string)) as {
      highlight(language: string, code: string, options: { base: string }): Promise<string>;
    };
    const out = await element.highlight("echo", 'echo "x"\nShout', { base: "/" });
    const pre = document.getElementById("static");
    if (pre) pre.innerHTML = out;
    return out;
  });
  expect(html).toContain('class="pg-t-keyword"');
  await expect(page.locator("#static .pg-t-keyword")).toHaveText("echo");
  // Coloured by playground.css, as in the editor; and still no frame: no engine started.
  const colour = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((e) => getComputedStyle(e).color);
  expect(await colour("#static .pg-t-keyword")).toBe(await colour("#echo .pg-t-keyword"));
  expect(await page.locator("iframe").count()).toBe(0);
});

test("the editor's geometry follows the page's tokens", async ({ page }) => {
  const echo = page.locator("#echo");
  await echo.evaluate((e) => {
    (e as HTMLElement).style.setProperty("--pg-editor-padding-block", "0px");
    (e as HTMLElement).style.setProperty("--pg-line-height", "2");
    (e as HTMLElement).style.setProperty("--pg-editor-gutters", "none");
  });
  const content = echo.locator(".cm-content");
  expect(await content.evaluate((e) => getComputedStyle(e).paddingTop)).toBe("0px");
  await expect(echo.locator(".cm-gutters")).toBeHidden();
  const line = await echo
    .locator(".cm-line")
    .first()
    .evaluate((e) => getComputedStyle(e).lineHeight);
  const size = await echo
    .locator(".cm-line")
    .first()
    .evaluate((e) => getComputedStyle(e).fontSize);
  expect(Number.parseFloat(line)).toBeCloseTo(2 * Number.parseFloat(size), 0);
});

test("stop() ends the engine now, and the next run starts it again", async ({ page }) => {
  type El = HTMLElement & { run(): Promise<void>; stop(): void };
  await page.evaluate(() => (document.getElementById("echo") as El).run());
  expect(await page.locator("iframe").count()).toBe(1);
  await page.evaluate(() => (document.getElementById("echo") as El).stop());
  await expect(page.locator("iframe")).toHaveCount(0);
  await page.evaluate(() => (document.getElementById("echo") as El).run());
  await expect(page.locator("iframe")).toHaveCount(1);
  const finals = await page.evaluate(
    () => window.chat.events.filter((e) => e.final && e.output === "run").length,
  );
  expect(finals).toBe(2);
});

test("items as Markdown, from the element's module", async ({ page }) => {
  const md = await page.evaluate(async () => {
    const element = (await import("/element/code-playground.js" as string)) as {
      itemsToMarkdown(items: unknown[]): string;
    };
    return element.itemsToMarkdown([
      { kind: "text/plain", data: "hi" },
      { kind: "application/vnd.playground.verdicts+json", data: [{ name: "adds", ok: true }] },
    ]);
  });
  expect(md).toBe("```text\nhi\n```\n\n- ✓ adds");
});
