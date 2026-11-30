import { describe, expect, it } from "vitest";
import { layoutGraph } from "./graph.ts";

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
});
