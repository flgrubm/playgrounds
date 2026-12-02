import { describe, expect, it } from "vitest";
import { graphDataSvg, graphSvg, layoutGraph } from "./graph.ts";

describe("graph layout", () => {
  it("places every node, routes every edge, and layers by direction", async () => {
    const layout = await layoutGraph({
      nodes: [
        { id: "a", label: "λx. x x" },
        { id: "b", label: "x", kind: "var" },
        { id: "c", label: "x" },
      ],
      edges: [
        { from: "a", to: "b", label: "fun" },
        { from: "a", to: "c" },
        { from: "a", to: "missing" },
      ],
      layout: "tree",
    });
    expect(layout.nodes.map((n) => n.id)).toEqual(["a", "b", "c"]);
    expect(layout.edges).toHaveLength(2);
    const at = (id: string) => layout.nodes.find((n) => n.id === id);
    expect(at("b")?.y).toBeGreaterThan(at("a")?.y ?? Infinity);
    expect(at("b")?.kind).toBe("var");
    for (const e of layout.edges) expect(e.points.length).toBeGreaterThanOrEqual(2);
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
  });

  it("draws a standalone SVG in currentColor, with every label escaped", async () => {
    const data = {
      nodes: [
        { id: "a", label: "<script>&" },
        { id: "b", label: 'say "hi"' },
      ],
      edges: [{ from: "a", to: "b", label: "a<b" }],
    };
    const svg = graphSvg(await layoutGraph(data));
    expect(svg).toMatch(
      /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 [\d.]+ [\d.]+"/,
    );
    expect(svg).toContain("&lt;script&gt;&amp;");
    expect(svg).toContain("say &quot;hi&quot;");
    expect(svg).toContain(">a&lt;b</text>");
    expect(svg).not.toMatch(/<script|class=|style=|var\(/);
    expect(svg.match(/<rect /g)).toHaveLength(2);
    expect(svg.match(/marker-end="url\(#a\)"/g)).toHaveLength(1);
    expect(svg).toContain('fill="currentColor"');
    // One layout per data object.
    expect(graphDataSvg(data)).toBe(graphDataSvg(data));
    expect(await graphDataSvg(data)).toBe(svg);
  });
});
