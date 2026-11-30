/**
 * The λ-calculus, the TypeScript template, in three browsers: streamed
 * reduction steps, the syntax tree of a selection, and a graph.
 *
 * Needs the built package: PLAYGROUND_PACKAGES (tests/prepare.ts), which the
 * `e2e` check sets. Without it the test is skipped.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { FULL } from "./sites.ts";

test.skip(
  !existsSync(join(process.env["E2E_DIR"] ?? ".cache/e2e", "packages", "lambda", "manifest.json")),
  "the λ-calculus package is not in the e2e directory (PLAYGROUND_PACKAGES)",
);

const URI = "playground:///l/main.lam";
const CODE = "id = \\x. x;\ntwo = \\f. \\x. f (f x);\ntwo id";

test("streams steps, and draws a tree and a graph", async ({ page }) => {
  await page.goto(`${FULL}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("lambda"));
  await page.evaluate(() => window.harness.activate("lambda"));
  await page.evaluate(
    ([uri, code]) => window.harness.open("lambda", uri as string, code as string),
    [URI, CODE],
  );

  const steps = await page.evaluate((uri) => window.harness.run("lambda", uri, "steps"), URI);
  expect(steps.result.status).toBe("ok");
  expect(steps.streamed.length).toBeGreaterThan(2);
  expect(JSON.stringify(steps.streamed.at(-1))).toContain("→ λx. x");

  const run = await page.evaluate((uri) => window.harness.run("lambda", uri, "run"), URI);
  expect(run.result.items?.[0]?.data).toEqual({ language: "lambda", text: "λx. x" });

  const graph = await page.evaluate((uri) => window.harness.run("lambda", uri, "graph"), URI);
  const data = graph.result.items?.[0]?.data as { nodes: unknown[]; edges: unknown[] };
  expect(data.nodes.length).toBe(data.edges.length + 1);
});
