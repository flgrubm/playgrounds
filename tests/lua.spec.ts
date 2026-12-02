/**
 * The Lua package in real browsers (docs/plan.md D45): activated through the
 * harness behind the page's strict policy, it runs a program on Lua 5.5 built
 * to WebAssembly (loaded by a classic worker from the package's own files,
 * using WebAssembly exception handling for Lua's errors), streams `print` and
 * `io.write`, reports an error as status `error` with its traceback and a
 * diagnostic, lists the bytecode, answers hover and completion for the
 * standard library, and underlines a syntax error in the editor.
 *
 * Needs the built package: PLAYGROUND_PACKAGES (tests/prepare.ts), which the
 * `e2e` check sets. Without it the test is skipped.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { FULL } from "./sites.ts";

const SITE = FULL;
const URI = "playground:///lua/main.lua";
const PROGRAM = [
  'local greeting = string.rep("Lua ", 2)',
  "io.write(greeting, 'says ')",
  'print(("hello"):upper())',
  "",
].join("\n");

test.skip(
  !existsSync(join(process.env["E2E_DIR"] ?? ".cache/e2e", "packages", "lua", "manifest.json")),
  "the Lua package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

test("Lua runs a program, answers hover and completion, and shows a syntax error", async ({
  page,
}) => {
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
  await page.evaluate(() => window.harness.load("lua"));

  await page.evaluate(({ uri, text }) => window.harness.editor("lua", uri, text), {
    uri: URI,
    text: PROGRAM,
  });
  const editor = page.locator("#editor-lua");
  // The grammar colours the text before and after activation.
  await expect(editor.locator(".pg-t-keyword, .pg-t-storage").first()).toBeAttached();

  // Run: both ways of writing, in order.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  // The output arrives in chunks of the run's choosing: compare the text, not the chunks.
  const ran = (): Promise<{ status?: string; text: string }> =>
    editor.getAttribute("data-ran").then((attribute) => {
      const parsed = JSON.parse(attribute ?? "{}") as {
        status?: string;
        streamed?: { data: { text: string } }[];
      };
      return {
        ...(parsed.status === undefined ? {} : { status: parsed.status }),
        text: (parsed.streamed ?? []).map((i) => i.data.text).join(""),
      };
    });
  await expect
    .poll(async () => (await ran()).text, { timeout: 60_000 })
    .toBe("Lua Lua says HELLO\n");
  expect((await ran()).status).toBe("ok");

  // A runtime error: status error, the message with its stack, a diagnostic at its line.
  const boom = await page.evaluate(async () => {
    const uri = "playground:///lua/boom.lua";
    window.harness.open("lua", uri, 'print("before")\nlocal t = nil\nprint(t.x)\n');
    const { streamed, result } = await window.harness.run("lua", uri);
    return {
      status: result.status,
      text: JSON.stringify(streamed),
      result: JSON.stringify(result),
    };
  });
  expect(boom.status).toBe("error");
  expect(boom.text).toContain("before");
  expect(boom.result).toContain("main.lua:3: attempt to index a nil value");
  expect(boom.result).toContain("application/vnd.playground.diagnostics+json");

  // Each run starts fresh.
  const fresh = await page.evaluate(async () => {
    const uri = "playground:///lua/fresh.lua";
    window.harness.open("lua", uri, "print(leftover)\nleftover = 1\n");
    await window.harness.run("lua", uri);
    const { streamed } = await window.harness.run("lua", uri);
    return JSON.stringify(streamed);
  });
  expect(fresh).toContain("nil");

  // An error in the host's `io.write` names the program's line, and none of the host's frames.
  const misuse = await page.evaluate(async () => {
    const uri = "playground:///lua/misuse.lua";
    window.harness.open("lua", uri, "print(1)\nio.write({})\n");
    const { result } = await window.harness.run("lua", uri);
    return JSON.stringify(result);
  });
  expect(misuse).toContain("main.lua:2: bad argument #1 to 'write'");
  expect(misuse).not.toContain("prelude");

  // The bytecode listing, with each instruction linked to its line.
  const listing = await page.evaluate(async (uri) => {
    const { result } = await window.harness.run("lua", uri, "bytecode");
    return JSON.stringify(result);
  }, URI);
  expect(listing).toContain("GETTABUP");
  expect(listing).toContain("mappings");

  // Hover: the signature of `string.rep`.
  const hover = await page.evaluate((uri) => window.harness.hover("lua", uri, 0, 25), URI);
  expect(JSON.stringify(hover)).toContain("string.rep (s, n [, sep])");

  // Completion: the members of `string`.
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("string.rev");
  // The popup's text, not the label's visibility: in the Nix sandbox WebKit gives a
  // text-only span an empty box.
  await expect(page.locator(".cm-tooltip-autocomplete")).toContainText("reverse", {
    timeout: 30_000,
  });
  await page.keyboard.press("Escape");
  await page.keyboard.insertText("\nx = = 1\n");

  // A syntax error: Lua's own message, under the text.
  await expect(editor.locator(".cm-lintRange-error").first()).toBeAttached({ timeout: 30_000 });

  expect(violations, violations.join("\n")).toEqual([]);
});
