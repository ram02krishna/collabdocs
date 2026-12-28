/** The real border of each element as a closed polygon, in its own unrotated space. */
import type { CanvasShape } from '@collabdocs/crdt';
import type { Vec } from './geometry';
import { isShapeVariant, variantPath } from './shapePaths';

const CURVE_STEPS = 16;
const ROUNDED = new Set<CanvasShape['kind']>(['rect', 'sticky', 'embed']);

type OutlineShape = Pick<CanvasShape, 'kind' | 'width' | 'height' | 'src' | 'radius'>;

function ellipseArc(cx: number, cy: number, rx: number, ry: number, from: number, to: number) {
  const steps = Math.max(2, Math.ceil((to - from) / 4));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
  });
}

/** Flattens the M/L/Q/C/Z path data produced by `variantPath`. */
function flatten(d: string): Vec[] {
  const out: Vec[] = [];
  for (const [, cmd, args] of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    if (cmd === 'Z') continue;
    const n = args!.trim().split(/\s+/).map(Number);
    const ctrl: Vec[] = [];
    for (let i = 0; i < n.length; i += 2) ctrl.push({ x: n[i]!, y: n[i + 1]! });
    if (cmd === 'M' || cmd === 'L') {
      out.push(...ctrl);
      continue;
    }
    const curve = [out[out.length - 1]!, ...ctrl];
    for (let step = 1; step <= CURVE_STEPS; step += 1) {
      const t = step / CURVE_STEPS;
      // De Casteljau: works for both quadratic and cubic segments.
      let level = curve;
      while (level.length > 1) {
        level = level.slice(1).map((p, i) => ({
          x: level[i]!.x + (p.x - level[i]!.x) * t,
          y: level[i]!.y + (p.y - level[i]!.y) * t,
        }));
      }
      out.push(level[0]!);
    }
  }
  return out;
}

export function outline(s: OutlineShape): Vec[] {
  const { width: w, height: h, kind } = s;
  if (kind === 'ellipse') return ellipseArc(w / 2, h / 2, w / 2, h / 2, 0, 360);
  if (kind === 'diamond') {
    return [
      { x: w / 2, y: 0 },
      { x: w, y: h / 2 },
      { x: w / 2, y: h },
      { x: 0, y: h / 2 },
    ];
  }
  if (kind === 'shape' && isShapeVariant(s.src)) return flatten(variantPath(s.src, w, h).d);
  const r = ROUNDED.has(kind) ? Math.max(0, Math.min(s.radius, w / 2, h / 2)) : 0;
  if (r === 0) {
    return [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
    ];
  }
  return [
    ...ellipseArc(r, r, r, r, 180, 270),
    ...ellipseArc(w - r, r, r, r, 270, 360),
    ...ellipseArc(w - r, h - r, r, r, 0, 90),
    ...ellipseArc(r, h - r, r, r, 90, 180),
  ];
}

const edges = (poly: Vec[]) => poly.map((a, i) => [a, poly[(i + 1) % poly.length]!] as const);

/** Closest border point to `p`, its distance, and the outward unit normal there. */
export function nearestOnOutline(poly: Vec[], p: Vec): { point: Vec; normal: Vec; dist: number } {
  const winding = Math.sign(edges(poly).reduce((sum, [a, b]) => sum + a.x * b.y - b.x * a.y, 0));
  const found = edges(poly).flatMap(([a, b]) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return [];
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (len * len)));
    const point = { x: a.x + dx * t, y: a.y + dy * t };
    const normal = { x: (dy / len) * winding, y: (-dx / len) * winding };
    return [{ point, normal, dist: Math.hypot(p.x - point.x, p.y - point.y) }];
  });
  if (found.length === 0) return { point: p, normal: { x: 0, y: -1 }, dist: 0 };
  const best = found.reduce((x, y) => (y.dist < x.dist ? y : x));
  // At a corner two edges are equally close, so point between them.
  const near = found.filter((f) => f.dist - best.dist < 0.01);
  const nx = near.reduce((sum, f) => sum + f.normal.x, 0);
  const ny = near.reduce((sum, f) => sum + f.normal.y, 0);
  const len = Math.hypot(nx, ny);
  return len < 1e-6 ? best : { ...best, normal: { x: nx / len, y: ny / len } };
}

export function pointInOutline(poly: Vec[], p: Vec): boolean {
  let inside = false;
  for (const [a, b] of edges(poly)) {
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x)) {
      inside = !inside;
    }
  }
  return inside;
}

/** Outermost border crossing of the ray from `from` through `to`. */
export function rayToOutline(poly: Vec[], from: Vec, to: Vec): Vec | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  let far = -1;
  for (const [a, b] of edges(poly)) {
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a.x - from.x) * ey - (a.y - from.y) * ex) / den;
    const u = ((a.x - from.x) * dy - (a.y - from.y) * dx) / den;
    if (t >= 0 && u >= -1e-6 && u <= 1 + 1e-6) far = Math.max(far, t);
  }
  return far < 0 ? null : { x: from.x + dx * far, y: from.y + dy * far };
}
