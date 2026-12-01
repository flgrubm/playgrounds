/**
 * The Haskell package in real browsers (docs/plan.md D26): activated through
 * the harness behind the page's strict policy, it starts GHC (the GHC API
 * compiled to WebAssembly, linked in the worker with `new Function`, so under
 * the `eval` policy), runs a program in GHC's bytecode interpreter, and
 * shows GHC's diagnostic for a type error under the text.
 *
 * Needs the built package: PLAYGROUND_PACKAGES (tests/prepare.ts), which the
 * `e2e` check sets. Without it the test is skipped. GHC takes seconds to
 * start and 255 MB of memory, so the timeouts are long.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { FULL } from "./sites.ts";
import { expect, test } from "@playwright/test";

const SITE = FULL;
const URI = "playground:///haskell/main.hs";
const PROGRAM = 'main :: IO ()\nmain = putStrLn "Hello from GHC"\n';

test.skip(
  !existsSync(join(process.env["E2E_DIR"] ?? ".cache/e2e", "packages", "haskell", "manifest.json")),
  "the Haskell package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Haskell runs a program and shows a diagnostic", async ({ page }) => {
  test.setTimeout(600_000);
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
  const started = Date.now();
  const download = await page.evaluate(() => window.harness.load("haskell"));
  console.log(`haskell: ready after ${Date.now() - started} ms`);
  expect(download).toMatchObject({ runtime: "wasm" });

  await page.evaluate(({ uri, text }) => window.harness.editor("haskell", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-haskell");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-string").first()).toBeAttached();

  // Run: compiled by GHC, interpreted, and printed.
  await editor.locator(".cm-content").click();
  const pressed = Date.now();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /Hello from GHC/, { timeout: 300_000 });
  console.log(
    `haskell: first run took ${Date.now() - pressed} ms, ${Date.now() - started} ms after the load began`,
  );
  const ran = JSON.parse((await editor.getAttribute("data-ran")) ?? "{}") as { status: string };
  expect(ran.status).toBe("ok");

  // Hover: the type of `putStrLn`, from the typechecked module.
  const hover = await page.evaluate((uri) => window.harness.hover("haskell", uri, 1, 8), URI);
  expect(JSON.stringify(hover)).toContain("putStrLn :: String -> IO ()");

  // Completion: the names in scope, with their types.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("use :: IO ()\nuse = putStrL");
  await page.keyboard.press("Control+Space");
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("putStrLn", {
    timeout: 120_000,
  });
  await page.keyboard.press("Escape");
  await page.keyboard.insertText('n "x"\n');

  // A type error: GHC's diagnostic under the text, while typing.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText('bad :: Int\nbad = 1 + "one"\n');
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 300_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
