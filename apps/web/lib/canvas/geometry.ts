import type { CanvasShape } from '@collabdocs/crdt';

export interface Vec {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** `screen = world * zoom + (x, y)` */
export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const rad = (deg: number) => (deg * Math.PI) / 180;

export function screenToWorld(vp: Viewport, p: Vec): Vec {
  return { x: (p.x - vp.x) / vp.zoom, y: (p.y - vp.y) / vp.zoom };
}

export function worldToScreen(vp: Viewport, p: Vec): Vec {
  return { x: p.x * vp.zoom + vp.x, y: p.y * vp.zoom + vp.y };
}

/** Changes zoom while keeping the world point under `focal` (screen space) stationary. */
export function zoomAt(vp: Viewport, focal: Vec, nextZoom: number): Viewport {
  const zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
  const world = screenToWorld(vp, focal);
  return { zoom, x: focal.x - world.x * zoom, y: focal.y - world.y * zoom };
}

export function rotatePoint(p: Vec, center: Vec, deg: number): Vec {
  if (deg === 0) return { x: p.x, y: p.y };
  const r = rad(deg);
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return { x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos };
}

export type BoxLike = Pick<CanvasShape, 'x' | 'y' | 'width' | 'height'> &
  Partial<Pick<CanvasShape, 'rotation'>>;

export function boxCenter(b: Rect): Vec {
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

export function boxCorners(b: BoxLike): [Vec, Vec, Vec, Vec] {
  const c = boxCenter(b);
  const rot = b.rotation ?? 0;
  return [
    rotatePoint({ x: b.x, y: b.y }, c, rot),
    rotatePoint({ x: b.x + b.width, y: b.y }, c, rot),
    rotatePoint({ x: b.x + b.width, y: b.y + b.height }, c, rot),
    rotatePoint({ x: b.x, y: b.y + b.height }, c, rot),
  ];
}

/** Axis-aligned bounds of a (possibly rotated) box. */
export function boxBounds(b: BoxLike): Rect {
  if (!b.rotation) return { x: b.x, y: b.y, width: b.width, height: b.height };
  const pts = boxCorners(b);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY };
}

export function unionRects(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function rectFromPoints(a: Vec, b: Vec): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y
  );
}

export function inflate(r: Rect, by: number): Rect {
  return { x: r.x - by, y: r.y - by, width: r.width + by * 2, height: r.height + by * 2 };
}

// ---------------------------------------------------------------------------------------------
// Points (lines, arrows, freehand)
// ---------------------------------------------------------------------------------------------

const POINT_CACHE = new Map<string, Vec[]>();
const MAX_POINTS = 4000;

/** Parses the normalised (0–1) point list stored on a shape. Tolerates malformed remote data. */
export function parsePoints(raw: string): Vec[] {
  if (!raw) return [];
  const cached = POINT_CACHE.get(raw);
  if (cached) return cached;
  let out: Vec[] = [];
  try {
    const arr: unknown = JSON.parse(raw);
    if (Array.isArray(arr)) {
      for (const p of arr.slice(0, MAX_POINTS)) {
        if (
          Array.isArray(p) &&
          typeof p[0] === 'number' &&
          typeof p[1] === 'number' &&
          Number.isFinite(p[0]) &&
          Number.isFinite(p[1])
        ) {
          out.push({ x: p[0], y: p[1] });
        }
      }
    }
  } catch {
    out = [];
  }
  if (POINT_CACHE.size > 300) POINT_CACHE.clear();
  POINT_CACHE.set(raw, out);
  return out;
}

export function stringifyPoints(points: Vec[]): string {
  const round = (n: number) => Math.round(n * 10000) / 10000;
  return JSON.stringify(points.map((p) => [round(p.x), round(p.y)]));
}

/** Points in the shape's own (unrotated) pixel space, relative to the box origin. */
export function localPoints(s: Pick<CanvasShape, 'points' | 'width' | 'height'>): Vec[] {
  return parsePoints(s.points).map((p) => ({ x: p.x * s.width, y: p.y * s.height }));
}

/** Points in world space (before rotation is applied). */
export function worldPoints(
  s: Pick<CanvasShape, 'points' | 'width' | 'height' | 'x' | 'y'>,
): Vec[] {
  return localPoints(s).map((p) => ({ x: p.x + s.x, y: p.y + s.y }));
}

/** Builds box + normalised points from world-space points. */
export function boxFromWorldPoints(
  points: Vec[],
): Pick<CanvasShape, 'x' | 'y' | 'width' | 'height' | 'points'> {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const width = Math.max(1, Math.max(...xs) - minX);
  const height = Math.max(1, Math.max(...ys) - minY);
  return {
    x: minX,
    y: minY,
    width,
    height,
    points: stringifyPoints(
      points.map((p) => ({ x: (p.x - minX) / width, y: (p.y - minY) / height })),
    ),
  };
}

export function distToSegment(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Ramer–Douglas–Peucker simplification, used to keep freehand strokes compact on the wire. */
export function simplifyPath(points: Vec[], tolerance: number): Vec[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    let maxDist = 0;
    let index = -1;
    for (let i = start + 1; i < end; i += 1) {
      const d = distToSegment(points[i]!, points[start]!, points[end]!);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (index !== -1 && maxDist > tolerance) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/** Smooth SVG path through points using midpoint quadratic curves. */
export function smoothPath(points: Vec[]): string {
  if (points.length === 0) return '';
  const first = points[0]!;
  if (points.length === 1) return `M ${first.x} ${first.y} l 0.01 0`;
  if (points.length === 2) return `M ${first.x} ${first.y} L ${points[1]!.x} ${points[1]!.y}`;
  let d = `M ${first.x} ${first.y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const p = points[i]!;
    const n = points[i + 1]!;
    d += ` Q ${p.x} ${p.y} ${(p.x + n.x) / 2} ${(p.y + n.y) / 2}`;
  }
  const last = points[points.length - 1]!;
  d += ` L ${last.x} ${last.y}`;
  return d;
}

export const CURVE_SAMPLES = 16;

/** The path a line or arrow is drawn along: its points, or a smooth curve through them. */
export function pathPoints(src: string, pts: Vec[]): Vec[] {
  if (src !== 'curve' || pts.length < 3) return pts;
  const out = [pts[0]!];
  for (let i = 0; i < pts.length - 1; i += 1) {
    // Catmull-Rom, so the curve passes through every point the user placed.
    const p0 = pts[i - 1] ?? pts[i]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[i + 2] ?? p2;
    for (let step = 1; step <= CURVE_SAMPLES; step += 1) {
      const t = step / CURVE_SAMPLES;
      const at = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b +
          (c - a) * t +
          (2 * a - 5 * b + 4 * c - d) * t * t +
          (3 * b - a - 3 * c + d) * t * t * t);
      out.push({ x: at(p0.x, p1.x, p2.x, p3.x), y: at(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  return out;
}

/** The point halfway along a path, by length. */
export function pathMiddle(pts: Vec[]): Vec {
  const lengths = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i]!.x, p.y - pts[i]!.y));
  let left = lengths.reduce((sum, n) => sum + n, 0) / 2;
  for (let i = 0; i < lengths.length; i += 1) {
    const len = lengths[i]!;
    if (len > 0 && left <= len) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      return { x: a.x + ((b.x - a.x) * left) / len, y: a.y + ((b.y - a.y) * left) / len };
    }
    left -= len;
  }
  return pts[0] ?? { x: 0, y: 0 };
}

/** Snaps the direction from `from` to `to` to the nearest multiple of `stepDeg`. */
export function snapAngle(from: Vec, to: Vec, stepDeg = 15): Vec {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return to;
  const step = rad(stepDeg);
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  return { x: from.x + Math.cos(angle) * len, y: from.y + Math.sin(angle) * len };
}

// ---------------------------------------------------------------------------------------------
// Hit testing
// ---------------------------------------------------------------------------------------------

type HitShape = Pick<
  CanvasShape,
  'kind' | 'x' | 'y' | 'width' | 'height' | 'rotation' | 'points' | 'strokeWidth'
> &
  Partial<Pick<CanvasShape, 'src'>>;

const LINEAR = new Set<CanvasShape['kind']>(['line', 'arrow', 'draw']);

export function isLinear(kind: CanvasShape['kind']): boolean {
  return LINEAR.has(kind);
}

export function pointInShape(s: HitShape, world: Vec, tolerance = 0): boolean {
  const local = rotatePoint(world, boxCenter(s), -s.rotation);
  const lx = local.x - s.x;
  const ly = local.y - s.y;
  const { width: w, height: h } = s;

  switch (s.kind) {
    // Only the border and the name grab a frame, so the shapes inside stay clickable.
    case 'frame': {
      const t = tolerance + 3;
      if (lx < -t || lx > w + t || ly < -24 || ly > h + t) return false;
      return ly < t || lx < t || lx > w - t || ly > h - t;
    }
    case 'ellipse': {
      const rx = w / 2 + tolerance;
      const ry = h / 2 + tolerance;
      return ((lx - w / 2) / rx) ** 2 + ((ly - h / 2) / ry) ** 2 <= 1;
    }
    case 'diamond':
      return (
        Math.abs(lx - w / 2) / (w / 2 + tolerance) + Math.abs(ly - h / 2) / (h / 2 + tolerance) <= 1
      );
    case 'line':
    case 'arrow':
    case 'draw': {
      const raw = localPoints(s);
      const pts = s.kind === 'draw' ? raw : pathPoints(s.src ?? '', raw);
      const reach = tolerance + s.strokeWidth / 2 + 3;
      if (pts.length === 1) return Math.hypot(lx - pts[0]!.x, ly - pts[0]!.y) <= reach;
      for (let i = 0; i < pts.length - 1; i += 1) {
        if (distToSegment({ x: lx, y: ly }, pts[i]!, pts[i + 1]!) <= reach) return true;
      }
      return false;
    }
    default:
      return lx >= -tolerance && lx <= w + tolerance && ly >= -tolerance && ly <= h + tolerance;
  }
}

// ---------------------------------------------------------------------------------------------
// Resizing
// ---------------------------------------------------------------------------------------------

export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const HANDLE_DIRS: Record<HandleId, { dx: -1 | 0 | 1; dy: -1 | 0 | 1 }> = {
  nw: { dx: -1, dy: -1 },
  n: { dx: 0, dy: -1 },
  ne: { dx: 1, dy: -1 },
  e: { dx: 1, dy: 0 },
  se: { dx: 1, dy: 1 },
  s: { dx: 0, dy: 1 },
  sw: { dx: -1, dy: 1 },
  w: { dx: -1, dy: 0 },
};

export const HANDLE_CURSORS: Record<HandleId, string> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
};

export const HANDLE_IDS = Object.keys(HANDLE_DIRS) as HandleId[];

export interface ResizeOptions {
  keepAspect?: boolean;
  fromCenter?: boolean;
  minSize?: number;
}

/**
 * Resizes a (possibly rotated) box by dragging one handle. The opposite handle stays fixed in
 * world space, so rotated shapes grow along their own axes.
 */
export function resizeFromHandle(
  start: BoxLike,
  handle: HandleId,
  pointer: Vec,
  opts: ResizeOptions = {},
): Rect {
  const min = opts.minSize ?? 8;
  const rot = start.rotation ?? 0;
  const c0 = boxCenter(start);
  const q = rotatePoint(pointer, c0, -rot);
  const qx = q.x - c0.x;
  const qy = q.y - c0.y;
  const { dx, dy } = HANDLE_DIRS[handle];
  const hw = start.width / 2;
  const hh = start.height / 2;

  let left = -hw;
  let right = hw;
  let top = -hh;
  let bottom = hh;

  if (opts.fromCenter) {
    if (dx !== 0) {
      const e = Math.max(Math.abs(qx), min / 2);
      left = -e;
      right = e;
    }
    if (dy !== 0) {
      const e = Math.max(Math.abs(qy), min / 2);
      top = -e;
      bottom = e;
    }
  } else {
    if (dx > 0) right = Math.max(qx, left + min);
    if (dx < 0) left = Math.min(qx, right - min);
    if (dy > 0) bottom = Math.max(qy, top + min);
    if (dy < 0) top = Math.min(qy, bottom - min);
  }

  if (opts.keepAspect && dx !== 0 && dy !== 0 && start.width > 0 && start.height > 0) {
    const scale = Math.max((right - left) / start.width, (bottom - top) / start.height);
    const nw = start.width * scale;
    const nh = start.height * scale;
    if (opts.fromCenter) {
      left = -nw / 2;
      right = nw / 2;
      top = -nh / 2;
      bottom = nh / 2;
    } else {
      if (dx > 0) right = left + nw;
      else left = right - nw;
      if (dy > 0) bottom = top + nh;
      else top = bottom - nh;
    }
  }

  const width = right - left;
  const height = bottom - top;
  const offset = rotatePoint(
    { x: c0.x + (left + right) / 2, y: c0.y + (top + bottom) / 2 },
    c0,
    rot,
  );
  return { x: offset.x - width / 2, y: offset.y - height / 2, width, height };
}

/** Maps a shape's box through the transformation that turns `from` into `to`. */
export function transformBox(box: Rect, from: Rect, to: Rect): Rect {
  const sx = from.width === 0 ? 1 : to.width / from.width;
  const sy = from.height === 0 ? 1 : to.height / from.height;
  return {
    x: to.x + (box.x - from.x) * sx,
    y: to.y + (box.y - from.y) * sy,
    width: Math.max(1, box.width * sx),
    height: Math.max(1, box.height * sy),
  };
}

// ---------------------------------------------------------------------------------------------
// Snapping & alignment
// ---------------------------------------------------------------------------------------------

export function snapValue(v: number, step: number): number {
  return Math.round(v / step) * step;
}

export interface Guide {
  axis: 'x' | 'y';
  /** World coordinate of the guide line on its axis. */
  pos: number;
  from: number;
  to: number;
}

/** Snaps a moving rect's edges/centres to other rects. Returns the correction and guides to draw. */
export function computeSnap(
  moving: Rect,
  others: Rect[],
  threshold: number,
): { dx: number; dy: number; guides: Guide[] } {
  const mx = [moving.x, moving.x + moving.width / 2, moving.x + moving.width];
  const my = [moving.y, moving.y + moving.height / 2, moving.y + moving.height];
  let bestDx = Infinity;
  let bestDy = Infinity;
  for (const o of others) {
    const ox = [o.x, o.x + o.width / 2, o.x + o.width];
    const oy = [o.y, o.y + o.height / 2, o.y + o.height];
    for (const a of mx) for (const b of ox) if (Math.abs(b - a) < Math.abs(bestDx)) bestDx = b - a;
    for (const a of my) for (const b of oy) if (Math.abs(b - a) < Math.abs(bestDy)) bestDy = b - a;
  }
  const dx = Math.abs(bestDx) <= threshold ? bestDx : 0;
  const dy = Math.abs(bestDy) <= threshold ? bestDy : 0;

  const snapped: Rect = { ...moving, x: moving.x + dx, y: moving.y + dy };
  const sx = [snapped.x, snapped.x + snapped.width / 2, snapped.x + snapped.width];
  const sy = [snapped.y, snapped.y + snapped.height / 2, snapped.y + snapped.height];
  const guides: Guide[] = [];
  const eps = 0.5;
  for (const o of others) {
    const ox = [o.x, o.x + o.width / 2, o.x + o.width];
    const oy = [o.y, o.y + o.height / 2, o.y + o.height];
    if (dx !== 0 || bestDx === 0) {
      for (const a of sx) {
        if (ox.some((b) => Math.abs(a - b) < eps)) {
          guides.push({
            axis: 'x',
            pos: a,
            from: Math.min(snapped.y, o.y),
            to: Math.max(snapped.y + snapped.height, o.y + o.height),
          });
        }
      }
    }
    if (dy !== 0 || bestDy === 0) {
      for (const a of sy) {
        if (oy.some((b) => Math.abs(a - b) < eps)) {
          guides.push({
            axis: 'y',
            pos: a,
            from: Math.min(snapped.x, o.x),
            to: Math.max(snapped.x + snapped.width, o.x + o.width),
          });
        }
      }
    }
  }
  return { dx, dy, guides };
}

export type AlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/** Returns the new top-left for each rect when aligned within their shared bounds. */
export function alignRects(rects: Rect[], mode: AlignMode): Vec[] {
  const b = unionRects(rects);
  if (!b) return [];
  return rects.map((r) => {
    switch (mode) {
      case 'left':
        return { x: b.x, y: r.y };
      case 'center':
        return { x: b.x + (b.width - r.width) / 2, y: r.y };
      case 'right':
        return { x: b.x + b.width - r.width, y: r.y };
      case 'top':
        return { x: r.x, y: b.y };
      case 'middle':
        return { x: r.x, y: b.y + (b.height - r.height) / 2 };
      case 'bottom':
        return { x: r.x, y: b.y + b.height - r.height };
    }
  });
}

/** Evenly spaces rects along an axis, keeping the outermost two in place. */
export function distributeRects(rects: Rect[], axis: 'x' | 'y'): Vec[] {
  if (rects.length < 3) return rects.map((r) => ({ x: r.x, y: r.y }));
  const order = rects.map((_, i) => i).sort((a, b) => rects[a]![axis] - rects[b]![axis]);
  const size = axis === 'x' ? 'width' : 'height';
  const first = rects[order[0]!]!;
  const last = rects[order[order.length - 1]!]!;
  const total = last[axis] + last[size] - first[axis];
  const used = order.reduce((sum, i) => sum + rects[i]![size], 0);
  const gap = (total - used) / (rects.length - 1);
  const out: Vec[] = rects.map((r) => ({ x: r.x, y: r.y }));
  let cursor = first[axis];
  for (const i of order) {
    out[i]![axis] = cursor;
    cursor += rects[i]![size] + gap;
  }
  return out;
}

/** Viewport that fits `bounds` inside a container with padding. */
export function fitViewport(
  bounds: Rect,
  container: { width: number; height: number },
  padding = 80,
  maxZoom = 1.5,
): Viewport {
  const w = Math.max(bounds.width, 1);
  const h = Math.max(bounds.height, 1);
  const zoom = clamp(
    Math.min((container.width - padding * 2) / w, (container.height - padding * 2) / h, maxZoom),
    MIN_ZOOM,
    MAX_ZOOM,
  );
  return {
    zoom,
    x: container.width / 2 - (bounds.x + w / 2) * zoom,
    y: container.height / 2 - (bounds.y + h / 2) * zoom,
  };
}
