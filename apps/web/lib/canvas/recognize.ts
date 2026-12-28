/** "Draw to shape": turns a rough freehand stroke into a clean shape when it clearly is one. */
import { distToSegment, simplifyPath, type Rect, type Vec } from './geometry';

export type Recognized =
  | { kind: 'rect' | 'ellipse' | 'diamond' | 'triangle'; box: Rect }
  | { kind: 'line' | 'arrow'; from: Vec; to: Vec };

const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

/** Evenly spaced samples, so slow (dense) parts of a stroke don't outweigh fast ones. */
function resample(points: Vec[], count: number): Vec[] {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += dist(points[i - 1]!, points[i]!);
  const step = total / (count - 1);
  const out = [points[0]!];
  let carried = 0;
  for (let i = 1; i < points.length; i += 1) {
    let a = points[i - 1]!;
    const b = points[i]!;
    let seg = dist(a, b);
    while (seg > 0 && carried + seg >= step) {
      const t = (step - carried) / seg;
      a = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      out.push(a);
      seg = dist(a, b);
      carried = 0;
    }
    carried += seg;
  }
  return out;
}

function meanError(samples: Vec[], poly: Vec[]): number {
  let sum = 0;
  for (const p of samples) {
    let best = Infinity;
    for (let i = 0; i < poly.length; i += 1)
      best = Math.min(best, distToSegment(p, poly[i]!, poly[(i + 1) % poly.length]!));
    sum += best;
  }
  return sum / samples.length;
}

export function recognizeShape(points: Vec[]): Recognized | null {
  if (points.length < 3) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const w = Math.max(...xs) - x;
  const h = Math.max(...ys) - y;
  const diag = Math.hypot(w, h);
  if (diag < 12) return null;
  const first = points[0]!;
  const last = points.at(-1)!;

  const closed = dist(first, last) < diag * 0.25 && Math.min(w, h) > diag * 0.12;
  if (!closed) {
    if (points.every((p) => distToSegment(p, first, last) < dist(first, last) * 0.08))
      return { kind: 'line', from: first, to: last };
    // One-stroke arrow: a long shaft, then short strokes doubling back from the tip.
    const corners = simplifyPath(points, diag * 0.04);
    if (corners.length >= 3 && corners.length <= 6) {
      const tip = corners[1]!;
      const shaft = dist(first, tip);
      const barbs = corners.slice(2);
      const back = (p: Vec) =>
        (p.x - tip.x) * (first.x - tip.x) + (p.y - tip.y) * (first.y - tip.y) > 0;
      if (barbs.every((p) => dist(p, tip) < shaft * 0.4) && back(barbs[0]!))
        return { kind: 'arrow', from: first, to: tip };
    }
    return null;
  }

  const at = (fx: number, fy: number) => ({ x: x + w * fx, y: y + h * fy });
  const candidates = {
    rect: [at(0, 0), at(1, 0), at(1, 1), at(0, 1)],
    diamond: [at(0.5, 0), at(1, 0.5), at(0.5, 1), at(0, 0.5)],
    triangle: [at(0.5, 0), at(1, 1), at(0, 1)],
    ellipse: Array.from({ length: 48 }, (_, i) => {
      const t = (i / 48) * Math.PI * 2;
      return at(0.5 + Math.cos(t) / 2, 0.5 + Math.sin(t) / 2);
    }),
  };
  const samples = resample(points, 64);
  const [kind, error] = (Object.keys(candidates) as Array<keyof typeof candidates>)
    .map((k) => [k, meanError(samples, candidates[k])] as const)
    .sort((a, b) => a[1] - b[1])[0]!;
  return error < diag * 0.045 ? { kind, box: { x, y, width: w, height: h } } : null;
}
