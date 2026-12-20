import type { CanvasShape } from '@collabdocs/crdt';
import {
  boxBounds,
  boxCorners,
  unionRects,
  worldPoints,
  worldToScreen,
  type HandleId,
  type Vec,
  type Viewport,
} from './geometry';

export type HandleTarget =
  { kind: 'resize'; handle: HandleId } | { kind: 'rotate' } | { kind: 'vertex'; index: number };

export interface HandleSpec {
  target: HandleTarget;
  pos: Vec;
}

export interface SelectionFrame {
  mode: 'single' | 'linear' | 'group';
  /** Screen-space outline (closed polygon). Empty for line-like shapes. */
  outline: Vec[];
  handles: HandleSpec[];
  /** Screen position of the rotation handle's stem start (top-centre of the outline). */
  stem: Vec | null;
}

const ROTATE_OFFSET = 26;
export const HANDLE_HIT_RADIUS = 9;
export const MAX_VERTEX_HANDLES = 24;

const mid = (a: Vec, b: Vec): Vec => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function boxHandles(corners: [Vec, Vec, Vec, Vec], horizontalOnly: boolean): HandleSpec[] {
  const [nw, ne, se, sw] = corners;
  const all: Array<[HandleId, Vec]> = [
    ['nw', nw],
    ['n', mid(nw, ne)],
    ['ne', ne],
    ['e', mid(ne, se)],
    ['se', se],
    ['s', mid(se, sw)],
    ['sw', sw],
    ['w', mid(sw, nw)],
  ];
  return all
    .filter(([id]) => !horizontalOnly || id === 'e' || id === 'w')
    .map(([handle, pos]) => ({ target: { kind: 'resize', handle }, pos }));
}

/** Everything needed to draw and hit-test the selection chrome for the current selection. */
export function selectionFrame(
  selected: CanvasShape[],
  vp: Viewport,
  editable: boolean,
): SelectionFrame | null {
  if (selected.length === 0) return null;

  if (selected.length === 1) {
    const s = selected[0]!;
    const canTransform = editable && !s.locked;

    if (s.kind === 'line' || s.kind === 'arrow') {
      const pts = worldPoints(s).map((p) => worldToScreen(vp, p));
      return {
        mode: 'linear',
        outline: [],
        stem: null,
        handles:
          canTransform && pts.length <= MAX_VERTEX_HANDLES
            ? pts.map((pos, index) => ({ target: { kind: 'vertex', index }, pos }))
            : [],
      };
    }

    const corners = boxCorners(s).map((p) => worldToScreen(vp, p)) as [Vec, Vec, Vec, Vec];
    const handles = canTransform ? boxHandles(corners, s.kind === 'text') : [];
    let stem: Vec | null = null;
    if (canTransform) {
      const top = mid(corners[0], corners[1]);
      const center = mid(corners[0], corners[2]);
      const dx = top.x - center.x;
      const dy = top.y - center.y;
      const len = Math.hypot(dx, dy) || 1;
      stem = top;
      handles.push({
        target: { kind: 'rotate' },
        pos: { x: top.x + (dx / len) * ROTATE_OFFSET, y: top.y + (dy / len) * ROTATE_OFFSET },
      });
    }
    return { mode: 'single', outline: corners, handles, stem };
  }

  const bounds = unionRects(selected.map((s) => boxBounds(s)))!;
  const corners: [Vec, Vec, Vec, Vec] = [
    worldToScreen(vp, { x: bounds.x, y: bounds.y }),
    worldToScreen(vp, { x: bounds.x + bounds.width, y: bounds.y }),
    worldToScreen(vp, { x: bounds.x + bounds.width, y: bounds.y + bounds.height }),
    worldToScreen(vp, { x: bounds.x, y: bounds.y + bounds.height }),
  ];
  const canTransform = editable && selected.every((s) => !s.locked);
  return {
    mode: 'group',
    outline: corners,
    handles: canTransform ? boxHandles(corners, false) : [],
    stem: null,
  };
}

export function hitHandle(
  handles: HandleSpec[],
  p: Vec,
  radius = HANDLE_HIT_RADIUS,
): HandleSpec | null {
  let best: HandleSpec | null = null;
  let bestDist = radius;
  for (const h of handles) {
    const d = Math.hypot(h.pos.x - p.x, h.pos.y - p.y);
    if (d <= bestDist) {
      best = h;
      bestDist = d;
    }
  }
  return best;
}
