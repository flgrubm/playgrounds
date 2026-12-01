/**
 * The Effekt package in real browsers (docs/plan.md D24): activated through the
 * harness behind the page's strict policy, it runs a program (Effekt's compiler,
 * built for JavaScript, compiles it to JavaScript, which runs from blob: URLs),
 * answers hover from its language server (the same compiler in a worker of its
 * own), and shows the server's diagnostic in the editor.
 *
 * Needs the built package: PLAYGROUND_PACKAGES (tests/prepare.ts), which the
 * `e2e` check sets. Without it the test is skipped.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { FULL } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///effekt/main.effekt";
const PROGRAM = 'def main() = {\n  println("Hello from Effekt")\n}\n';

test.skip(
  !existsSync(join(process.env["E2E_DIR"] ?? ".cache/e2e", "packages", "effekt", "manifest.json")),
  "the Effekt package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Effekt runs a program, answers hover, and shows a diagnostic", async ({ page }) => {
  test.setTimeout(300_000);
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
  const download = await page.evaluate(() => window.harness.load("effekt"));
  expect(download).toMatchObject({ runtime: "js+js" });

  await page.evaluate(({ uri, text }) => window.harness.editor("effekt", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-effekt");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword").first()).toHaveText("def");

  // Run: compiled, evaluated, and printed.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Hello from Effekt/, { timeout: 120_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // Hover: the server's answer for `println`.
  const hover = await page.evaluate((uri) => window.harness.hover("effekt", uri, 1, 4), URI);
  expect(JSON.stringify(hover)).toContain("println");

  // A type error: the server's diagnostic under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText('def bad(): Int = "one"\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 120_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
