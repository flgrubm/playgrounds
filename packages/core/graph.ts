/**
 * Graph items laid out by the host (docs/plan.md D14), so a language never
 * ships a layout engine. dagre (MIT) does layered and tree layouts and is
 * loaded on the first graph; `force` falls back to layered until a
 * language needs more. Sizes are estimated from the labels (a monospace
 * font), so this runs without a DOM.
 */
import type { KindData } from "../protocol/index.ts";

type GraphData = KindData<"application/vnd.playground.graph+json">;

export interface LaidOutNode {
  id: string;
  label: string;
  kind?: string;
  /** Centre. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LaidOutEdge {
  from: string;
  to: string;
  label?: string;
  points: { x: number; y: number }[];
}

export interface Layout {
  width: number;
  height: number;
  nodes: LaidOutNode[];
  edges: LaidOutEdge[];
}

const CHAR = 7.8;
const PAD = 12;
const HEIGHT = 28;
const MARGIN = 8;

export async function layoutGraph(data: GraphData): Promise<Layout> {
  const dagre = await import("@dagrejs/dagre");
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({
    rankdir: "TB",
    nodesep: 24,
    ranksep: data.layout === "tree" ? 32 : 40,
    marginx: MARGIN,
    marginy: MARGIN,
  });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of data.nodes)
    g.setNode(n.id, { label: n.label, width: n.label.length * CHAR + 2 * PAD, height: HEIGHT });
  data.edges.forEach((e, i) => {
    if (!g.hasNode(e.from) || !g.hasNode(e.to)) return;
    g.setEdge(
      e.from,
      e.to,
      e.label ? { label: e.label, width: e.label.length * CHAR, height: 14 } : {},
      String(i),
    );
  });
  dagre.layout(g);
  const graph = g.graph();
  const nodes = data.nodes.map((n) => {
    const laid = g.node(n.id);
    return {
      id: n.id,
      label: n.label,
      ...(n.kind ? { kind: n.kind } : {}),
      x: laid.x,
      y: laid.y,
      width: laid.width,
      height: laid.height,
    };
  });
  const edges: LaidOutEdge[] = [];
  data.edges.forEach((e, i) => {
    const laid = g.edge({ v: e.from, w: e.to, name: String(i) });
    if (!laid) return;
    edges.push({
      from: e.from,
      to: e.to,
      ...(e.label ? { label: e.label } : {}),
      points: laid.points ?? [],
    });
  });
  return { width: graph.width ?? 0, height: graph.height ?? 0, nodes, edges };
}
