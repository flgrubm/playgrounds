/**
 * The JavaScript package in real browsers (docs/plan.md D27): activated
 * through the harness behind the page's strict policy, it runs a program
 * (an import of a blob: URL), reports an uncaught exception as status
 * `error`, answers hover from TypeScript's language service and underlines a
 * syntax error in the editor (JavaScript is not type-checked).
 *
 * Needs the built package: PLAYGROUND_PACKAGES (tests/prepare.ts), which the
 * `e2e` check sets. Without it the test is skipped.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { FULL } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///javascript/main.js";
const PROGRAM = [
  "const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));",
  "await sleep(5);",
  'const greeting = "Hello from JavaScript";',
  "console.log(greeting);",
  "",
].join("\n");

test.skip(
  !existsSync(
    join(process.env["E2E_DIR"] ?? ".cache/e2e", "packages", "javascript", "manifest.json"),
  ),
  "the JavaScript package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("JavaScript runs a program, answers hover, and shows a syntax error", async ({ page }) => {
  test.setTimeout(120_000);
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
  await page.evaluate(() => window.harness.load("javascript"));

  await page.evaluate(({ uri, text }) => window.harness.editor("javascript", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-javascript");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: imported from a blob: URL, and printed.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Hello from JavaScript/, { timeout: 60_000 });
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // An uncaught exception: status error, and its message.
  const boom = await page.evaluate(async () => {
    const uri = "playground:///javascript/boom.js";
    window.harness.open("javascript", uri, 'console.log("before");\nthrow new Error("boom");\n');
    const { streamed, result } = await window.harness.run("javascript", uri);
    return { status: result.status, text: JSON.stringify(streamed) };
  });
  expect(boom.status).toBe("error");
  expect(boom.text).toContain("Uncaught Error: boom");

  // Hover: the language service's answer for `console`.
  const hover = await page.evaluate((uri) => window.harness.hover("javascript", uri, 3, 2), URI);
  expect(JSON.stringify(hover)).toContain("console");

  // A syntax error: the service's diagnostic under the text.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("let x = ;\n");
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 60_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
