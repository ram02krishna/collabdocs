/**
 * Arrow binding. A binding is `"<shapeId>|<anchor>"`; bound ends are derived from the target.
 * The anchor is one of:
 * - `@u,v`: a fixed spot on the outline, as fractions of the target's box, so it follows
 *   moves, resizes and rotation;
 * - `top|right|bottom|left`: the middle of a side;
 * - `auto`: wherever the outline faces the other end of the arrow.
 */
import type { CanvasShape } from '@collabdocs/crdt';
import { boxCenter, boxFromWorldPoints, rotatePoint, worldPoints, type Vec } from './geometry';
import { nearestOnOutline, outline, pointInOutline, rayToOutline } from './outline';

export const SIDES = ['top', 'right', 'bottom', 'left'] as const;
export type Side = (typeof SIDES)[number];
const GAP = 6;
const BINDABLE = new Set([
  'rect',
  'ellipse',
  'diamond',
  'sticky',
  'text',
  'shape',
  'image',
  'icon',
  'embed',
]);
const NORMAL: Record<Side, Vec> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

export const bindingTarget = (binding: string) => binding.split('|')[0] ?? '';

/** World position to the target's own unrotated space, relative to its box origin. */
function toLocal(s: CanvasShape, p: Vec): Vec {
  const l = rotatePoint(p, boxCenter(s), -s.rotation);
  return { x: l.x - s.x, y: l.y - s.y };
}

const toWorld = (s: CanvasShape, p: Vec): Vec =>
  rotatePoint({ x: s.x + p.x, y: s.y + p.y }, boxCenter(s), s.rotation);

/** Where the outline is crossed going from the centre towards the local point `to`. */
function facing(s: CanvasShape, to: Vec) {
  const poly = outline(s);
  const c = { x: s.width / 2, y: s.height / 2 };
  return nearestOnOutline(poly, rayToOutline(poly, c, to) ?? to);
}

function sideAnchor(s: CanvasShape, side: Side) {
  const n = NORMAL[side];
  return facing(s, { x: (s.width / 2) * (1 + n.x), y: (s.height / 2) * (1 + n.y) });
}

/** The outline point a binding is fixed to, or null when it is `auto`. */
function pinned(s: CanvasShape, anchor: string) {
  if ((SIDES as readonly string[]).includes(anchor)) return sideAnchor(s, anchor as Side);
  if (!anchor.startsWith('@')) return null;
  const [u, v] = anchor.slice(1).split(',').map(Number);
  if (!Number.isFinite(u) || !Number.isFinite(v)) return null;
  return nearestOnOutline(outline(s), { x: u! * s.width, y: v! * s.height });
}

/** World position of a pinned binding on its target's outline, for highlighting. */
export function pinnedPoint(s: CanvasShape, anchor: string): Vec | null {
  const hit = pinned(s, anchor);
  return hit ? toWorld(s, hit.point) : null;
}

/** The target's outline in world space. */
export const worldOutline = (s: CanvasShape): Vec[] => outline(s).map((p) => toWorld(s, p));

/** The binding an arrow end dropped at `p` should get, or '' for none. */
export function bindingAt(shapes: CanvasShape[], p: Vec, reach: number): string {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i]!;
    if (!BINDABLE.has(s.kind)) continue;
    const l = toLocal(s, p);
    if (l.x < -reach || l.x > s.width + reach) continue;
    if (l.y < -reach || l.y > s.height + reach) continue;
    const poly = outline(s);
    const hit = nearestOnOutline(poly, l);
    const inside = pointInOutline(poly, l);
    if (!inside && hit.dist > reach) continue;
    // Well inside the element: let the arrow choose its own spot as things move.
    if (inside && hit.dist > Math.min(reach, Math.min(s.width, s.height) / 4)) {
      return `${s.id}|auto`;
    }
    // A light snap to the middle of a side; anywhere else on the border stays where it was put.
    const side = SIDES.find((name) => {
      const a = sideAnchor(s, name).point;
      return Math.hypot(a.x - hit.point.x, a.y - hit.point.y) <= reach / 2;
    });
    const round = (n: number) => Math.round(n * 10000) / 10000;
    const u = round(hit.point.x / Math.max(1, s.width));
    const v = round(hit.point.y / Math.max(1, s.height));
    return `${s.id}|${side ?? `@${u},${v}`}`;
  }
  return '';
}

/** Orthogonal path that leaves a bound end along its side's direction. */
function elbow(a: Vec, b: Vec, from?: Side, to?: Side): Vec[] {
  const flat = (side?: Side) => (side ? side === 'left' || side === 'right' : undefined);
  const h1 = flat(from) ?? Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const h2 = flat(to) ?? h1;
  if (h1 && h2) {
    const x = (a.x + b.x) / 2;
    return [a, { x, y: a.y }, { x, y: b.y }, b];
  }
  if (!h1 && !h2) {
    const y = (a.y + b.y) / 2;
    return [a, { x: a.x, y }, { x: b.x, y }, b];
  }
  return [a, h1 ? { x: b.x, y: a.y } : { x: a.x, y: b.y }, b];
}

export const isElbow = (pts: Vec[]) =>
  pts.length > 2 &&
  pts.slice(1).every((p, i) => Math.abs(p.x - pts[i]!.x) < 1 || Math.abs(p.y - pts[i]!.y) < 1);

/** Returns `shapes` with every bound arrow re-routed. Unbound shapes keep their identity. */
export function resolveConnectors(shapes: CanvasShape[]): CanvasShape[] {
  if (!shapes.some((s) => s.startBinding || s.endBinding)) return shapes;
  const byId = new Map(shapes.map((s) => [s.id, s]));
  return shapes.map((s) => {
    if (!s.startBinding && !s.endBinding) return s;
    const pts = worldPoints(s);
    if (pts.length < 2) return s;
    const ends = [s.startBinding, s.endBinding].map((binding) => {
      const target = byId.get(bindingTarget(binding));
      if (!target) return null;
      return { target, fixed: pinned(target, binding.split('|')[1] ?? 'auto') };
    });
    if (!ends[0] && !ends[1]) return s;
    const bent = !s.src && isElbow(pts);
    const last = pts.length - 1;
    // What an automatic end aims at: the neighbouring point, else the other end.
    const aimAt = (i: number): Vec => {
      if (pts.length > 2 && !bent) return pts[i === 0 ? 1 : last - 1]!;
      const other = ends[1 - i];
      if (!other) return pts[i === 0 ? last : 0]!;
      return other.fixed ? toWorld(other.target, other.fixed.point) : boxCenter(other.target);
    };
    const resolved = ends.map((end, i) => {
      if (!end) return { point: pts[i === 0 ? 0 : last]!, side: undefined };
      const { target } = end;
      let hit = end.fixed;
      if (!hit) {
        const aim = aimAt(i);
        // Elbow arrows look tidiest leaving from the middle of a side.
        hit = bent
          ? SIDES.map((name) => sideAnchor(target, name)).reduce((best, next) => {
              const d = (h: typeof next) => {
                const w = toWorld(target, h.point);
                return Math.hypot(w.x - aim.x, w.y - aim.y);
              };
              return d(next) < d(best) ? next : best;
            })
          : facing(target, toLocal(target, aim));
      }
      const { point, normal } = hit;
      const n = rotatePoint(normal, { x: 0, y: 0 }, target.rotation);
      const side: Side =
        Math.abs(n.x) >= Math.abs(n.y) ? (n.x > 0 ? 'right' : 'left') : n.y > 0 ? 'bottom' : 'top';
      const out = { x: point.x + normal.x * GAP, y: point.y + normal.y * GAP };
      return { point: toWorld(target, out), side };
    });
    const [a, b] = resolved.map((r) => r.point) as [Vec, Vec];
    const sides = resolved.map((r) => r.side);
    const route = bent ? elbow(a, b, sides[0], sides[1]) : [a, ...pts.slice(1, last), b];
    return { ...s, ...boxFromWorldPoints(route), rotation: 0 };
  });
}
