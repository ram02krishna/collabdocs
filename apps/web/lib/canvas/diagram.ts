import { diamond, ellipse, polyline, rect, text, type LibrarySpec } from './library';

export interface DiagramData {
  nodes: Array<{ id: string; label: string; kind: 'rect' | 'diamond' | 'ellipse' }>;
  edges: Array<{ source: string; target: string; label: string }>;
}

const WIDTH = 180;
const HEIGHT = 90;
const GAP_X = 70;
const GAP_Y = 90;

/** Puts each node one row below its deepest parent. Edges that close a loop are ignored. */
export function layerNodes({ nodes, edges }: DiagramData): Map<string, number> {
  const loops = new Set<DiagramData['edges'][number]>();
  const state = new Map<string, 'open' | 'done'>();
  const order: string[] = [];
  const visit = (id: string) => {
    state.set(id, 'open');
    for (const edge of edges.filter((e) => e.source === id)) {
      if (state.get(edge.target) === 'open') loops.add(edge);
      else if (!state.has(edge.target)) visit(edge.target);
    }
    state.set(id, 'done');
    order.unshift(id);
  };
  for (const node of nodes) if (!state.has(node.id)) visit(node.id);

  const layers = new Map(order.map((id) => [id, 0]));
  for (const id of order) {
    for (const edge of edges) {
      if (edge.source !== id || loops.has(edge)) continue;
      layers.set(edge.target, Math.max(layers.get(edge.target)!, layers.get(id)! + 1));
    }
  }
  return layers;
}

/** Turns the model's nodes and edges into canvas shapes, laid out top to bottom. */
export function buildDiagram(data: DiagramData): LibrarySpec[] {
  const layers = layerNodes(data);
  const rows: string[][] = [];
  for (const node of data.nodes) (rows[layers.get(node.id)!] ??= []).push(node.id);

  const position = new Map<string, { x: number; y: number }>();
  rows.forEach((row, layer) => {
    const width = row.length * WIDTH + (row.length - 1) * GAP_X;
    row.forEach((id, i) => {
      position.set(id, { x: i * (WIDTH + GAP_X) - width / 2, y: layer * (HEIGHT + GAP_Y) });
    });
  });
  const right = Math.max(...[...position.values()].map((p) => p.x + WIDTH));

  const make = { rect, ellipse, diamond };
  const shapes = data.nodes.map((node) => {
    const { x, y } = position.get(node.id)!;
    return make[node.kind](x, y, WIDTH, HEIGHT, node.label);
  });

  let detours = 0;
  const arrows = data.edges.flatMap((edge) => {
    const from = position.get(edge.source)!;
    const to = position.get(edge.target)!;
    let points;
    if (layers.get(edge.target)! === layers.get(edge.source)! + 1) {
      points = [
        { x: from.x + WIDTH / 2, y: from.y + HEIGHT },
        { x: to.x + WIDTH / 2, y: to.y },
      ];
    } else {
      // Loops and row-skipping edges go round the right-hand side, clear of the boxes.
      const lane = right + 40 + detours++ * 24;
      points = [
        { x: from.x + WIDTH, y: from.y + HEIGHT / 2 },
        { x: lane, y: from.y + HEIGHT / 2 },
        { x: lane, y: to.y + HEIGHT / 2 },
        { x: to.x + WIDTH, y: to.y + HEIGHT / 2 },
      ];
    }
    const arrow = polyline('arrow', points);
    if (!edge.label) return [arrow];
    const [a, b] = points.length === 2 ? points : [points[1]!, points[2]!];
    const labelX = (a!.x + b!.x) / 2 + 6;
    const labelY = (a!.y + b!.y) / 2 - 12;
    return [arrow, text(labelX, labelY, 80, 24, edge.label, { fontSize: 14 })];
  });

  // Arrows first, so boxes are drawn over any line that passes behind them.
  return [...arrows, ...shapes];
}
