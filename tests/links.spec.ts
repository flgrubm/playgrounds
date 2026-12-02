/**
 * Outputs that link to the document (docs/plan.md D39): a code item's
 * mappings both ways, an item's source, tree and graph nodes' ranges; a
 * graph's rank-skipping edge and self-loop drawn inside it; and an SVG in
 * the page's colours, again when the theme changes. The `links` test
 * package makes these outputs (tests/packages/links).
 *
 * Pointer events on text spans are dispatched, not moved to: in the Nix
 * sandbox, WebKit lays out a text-only span of the output with an empty box,
 * so Playwright waits for it to be visible forever. What the tests check is
 * the wiring of those events; the editor and graph nodes take a real pointer.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { FULL } from "./sites.ts";

// An action that cannot happen fails with its call log, not the test's timeout.
test.use({ actionTimeout: 15_000 });

/**
 * The pointer onto (`mouseover`, `mouseenter`) or off (`mouseleave`) an
 * element. As a browser's, `mouseenter` and `mouseleave` do not bubble.
 */
const pointer = (target: Locator, type: "mouseover" | "mouseenter" | "mouseleave") =>
  target.dispatchEvent(type, { bubbles: type === "mouseover", composed: true });

/** The document text the editor marks as linked. */
const linked = (el: Locator) => el.locator(".cm-content .pg-linked");

async function run(page: Page): Promise<Locator> {
  await page.goto(`${FULL}/links.html`);
  const el = page.locator("#links");
  await el.locator(".pg-run").click();
  await expect(el.locator(".pg-item-code")).toContainText("BETA");
  return el;
}

test("a code item's mappings link both ways, and its source shows while on it", async ({
  page,
}) => {
  const el = await run(page);
  const frame = el.locator(".pg-item-frame").first();
  const code = el.locator(".pg-item-code code");
  // Output → document: onto the item, then onto a mapped piece.
  await pointer(frame, "mouseenter");
  await expect(linked(el)).toHaveText("alpha");
  await pointer(el.locator(".pg-map", { hasText: "BETA" }), "mouseover");
  await expect(linked(el)).toHaveText("beta");
  await expect(el.locator(".pg-map.pg-linked")).toHaveText("BETA");
  // Off the mapped text, still on the item: the item's source, the first line.
  await pointer(code, "mouseleave");
  await expect(linked(el)).toHaveText("alpha");
  // Off the item: nothing.
  await pointer(frame, "mouseleave");
  await expect(linked(el)).toHaveCount(0);

  // Document → output.
  await el
    .locator(".cm-line")
    .nth(2)
    .hover({ position: { x: 4, y: 4 } });
  await expect(el.locator(".pg-map.pg-linked")).toHaveText("GAMMA");
  await el.locator(".pg-toolbar").hover();
  await expect(el.locator(".pg-map.pg-linked")).toHaveCount(0);

  // The keyboard: a mapped piece takes focus and marks its range.
  await el.locator(".pg-map", { hasText: "ALPHA" }).focus();
  await expect(linked(el)).toHaveText("alpha");
});

test("tree and graph nodes link to their ranges; the graph's edges stay inside it", async ({
  page,
}) => {
  const el = await run(page);
  const leaf = el.locator(".pg-tree-leaf", { hasText: "beta" });
  await pointer(leaf, "mouseenter");
  await expect(linked(el)).toHaveText("beta");
  await pointer(leaf, "mouseleave");
  await expect(linked(el)).toHaveCount(0);

  const node = el.locator(".pg-graph-node", { hasText: "gamma" });
  await node.hover();
  await expect(linked(el)).toHaveText("gamma");

  // Every edge, the rank-skipping one and the self-loop included, lies in the drawing.
  const outside = await el.locator("svg.pg-item-graph").evaluate((svg) => {
    const box = (svg as SVGSVGElement).viewBox.baseVal;
    return [...svg.querySelectorAll<SVGGraphicsElement>(".pg-graph-edge path")].flatMap((p) => {
      const b = p.getBBox();
      return b.x >= box.x - 0.5 &&
        b.y >= box.y - 0.5 &&
        b.x + b.width <= box.x + box.width + 0.5 &&
        b.y + b.height <= box.y + box.height + 0.5
        ? []
        : [p.getAttribute("d")];
    });
  });
  expect(outside).toEqual([]);
  await expect(el.locator(".pg-graph-edge")).toHaveCount(4);
});

test("diagnostics link to their ranges, and the editor marks tree and graph nodes", async ({
  page,
}) => {
  const el = await run(page);
  // A diagnostic, output → document.
  const diagnostic = el.locator(".pg-item-diagnostics li");
  await expect(diagnostic).toContainText("the second line");
  await pointer(diagnostic, "mouseenter");
  await expect(linked(el)).toHaveText("beta");
  await pointer(diagnostic, "mouseleave");
  await expect(linked(el)).toHaveCount(0);

  // Document → tree, graph and diagnostics: the pointer on the third line, then the second.
  await el
    .locator(".cm-line")
    .nth(2)
    .hover({ position: { x: 4, y: 4 } });
  await expect(el.locator(".pg-tree-leaf.pg-linked")).toHaveText("gamma");
  await expect(el.locator(".pg-graph-node.pg-linked")).toHaveText("gamma");
  await el
    .locator(".cm-line")
    .nth(1)
    .hover({ position: { x: 4, y: 4 } });
  await expect(el.locator(".pg-item-diagnostics li.pg-linked")).toContainText("the second line");
  await el.locator(".pg-toolbar").hover();
  await expect(el.locator(".pg-linked")).toHaveCount(0);
});

test("a graph downloads as one SVG file", async ({ page }) => {
  const el = await run(page);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    el.locator(".pg-graph-save").click(),
  ]);
  expect(download.suggestedFilename()).toBe("graph.svg");
  const path = await download.path();
  const { readFile } = await import("node:fs/promises");
  const svg = await readFile(path, "utf8");
  expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  expect(svg).toContain(">gamma</text>");
});

test("an SVG item takes the page's colours, and follows a theme change", async ({ page }) => {
  const el = await run(page);
  const img = el.locator("img.pg-item-svg");
  /** The colour of the image's middle pixel. */
  const pixel = () =>
    img.evaluate(async (i: HTMLImageElement) => {
      await i.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 20;
      const context = canvas.getContext("2d");
      context?.drawImage(i, 0, 0);
      const [r, g, b] = context?.getImageData(10, 10, 1, 1).data ?? [];
      return `rgb(${r}, ${g}, ${b})`;
    });
  // The light theme's foreground (#1f2328), not the SVG's fallback.
  await expect.poll(pixel).toBe("rgb(31, 35, 40)");
  await el.evaluate((e) => e.setAttribute("data-theme", "dark"));
  // The dark theme's (#e6edf3).
  await expect.poll(pixel).toBe("rgb(230, 237, 243)");
});
