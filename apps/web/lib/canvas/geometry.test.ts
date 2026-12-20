import { describe, expect, it } from 'vitest';
import {
  alignRects,
  boxBounds,
  boxFromWorldPoints,
  computeSnap,
  distributeRects,
  fitViewport,
  parsePoints,
  pointInShape,
  resizeFromHandle,
  screenToWorld,
  simplifyPath,
  snapAngle,
  worldToScreen,
  worldPoints,
  zoomAt,
} from './geometry';

const near = (a: number, b: number, digits = 6) => expect(a).toBeCloseTo(b, digits);

describe('viewport maths', () => {
  it('round-trips screen and world coordinates', () => {
    const vp = { x: 120, y: -40, zoom: 1.75 };
    const p = { x: 333, y: 91 };
    const back = worldToScreen(vp, screenToWorld(vp, p));
    near(back.x, p.x);
    near(back.y, p.y);
  });

  it('keeps the focal world point fixed while zooming', () => {
    const vp = { x: 50, y: 30, zoom: 1 };
    const focal = { x: 400, y: 260 };
    const before = screenToWorld(vp, focal);
    const next = zoomAt(vp, focal, 2.5);
    const after = screenToWorld(next, focal);
    near(after.x, before.x);
    near(after.y, before.y);
    expect(next.zoom).toBe(2.5);
  });

  it('clamps zoom', () => {
    expect(zoomAt({ x: 0, y: 0, zoom: 1 }, { x: 0, y: 0 }, 100).zoom).toBe(8);
    expect(zoomAt({ x: 0, y: 0, zoom: 1 }, { x: 0, y: 0 }, 0.0001).zoom).toBe(0.1);
  });

  it('fits bounds in the container', () => {
    const vp = fitViewport(
      { x: 0, y: 0, width: 1000, height: 500 },
      { width: 1000, height: 700 },
      100,
    );
    near(vp.zoom, 0.8);
    const c = worldToScreen(vp, { x: 500, y: 250 });
    near(c.x, 500);
    near(c.y, 350);
  });
});

describe('bounds and hit testing', () => {
  it('computes the AABB of a rotated box', () => {
    const b = boxBounds({ x: 0, y: 0, width: 100, height: 20, rotation: 90 });
    near(b.width, 20, 4);
    near(b.height, 100, 4);
  });

  it('hits rotated rectangles through their own axes', () => {
    const rect = {
      kind: 'rect',
      x: 0,
      y: 0,
      width: 100,
      height: 20,
      rotation: 90,
      points: '',
      strokeWidth: 2,
    } as const;
    // Rotated 90deg about (50, 10) the box spans x 40..60, y -40..60.
    expect(pointInShape(rect, { x: 80, y: 10 })).toBe(false);
    expect(pointInShape(rect, { x: 50, y: 70 })).toBe(false);
    expect(pointInShape(rect, { x: 50, y: 50 })).toBe(true);
    expect(pointInShape(rect, { x: 50, y: -30 })).toBe(true);
  });

  it('hits ellipses and diamonds by their outline, not their box', () => {
    const base = { x: 0, y: 0, width: 100, height: 100, rotation: 0, points: '', strokeWidth: 2 };
    expect(pointInShape({ ...base, kind: 'ellipse' }, { x: 2, y: 2 })).toBe(false);
    expect(pointInShape({ ...base, kind: 'ellipse' }, { x: 50, y: 50 })).toBe(true);
    expect(pointInShape({ ...base, kind: 'diamond' }, { x: 5, y: 5 })).toBe(false);
    expect(pointInShape({ ...base, kind: 'diamond' }, { x: 50, y: 10 })).toBe(true);
  });

  it('hits lines only near the stroke', () => {
    const box = boxFromWorldPoints([
      { x: 0, y: 0 },
      { x: 100, y: 100 },
    ]);
    const line = { kind: 'line', rotation: 0, strokeWidth: 2, ...box } as const;
    expect(pointInShape(line, { x: 50, y: 50 }, 2)).toBe(true);
    expect(pointInShape(line, { x: 90, y: 10 }, 2)).toBe(false);
  });
});

describe('points', () => {
  it('normalises and restores world points', () => {
    const pts = [
      { x: 40, y: 10 },
      { x: 140, y: 60 },
      { x: 90, y: 110 },
    ];
    const box = boxFromWorldPoints(pts);
    const back = worldPoints(box);
    back.forEach((p, i) => {
      near(p.x, pts[i]!.x, 2);
      near(p.y, pts[i]!.y, 2);
    });
  });

  it('survives malformed input', () => {
    expect(parsePoints('not json')).toEqual([]);
    expect(parsePoints('{"a":1}')).toEqual([]);
    expect(parsePoints('[[0,0],["a",1],[1,1],null]')).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ]);
  });

  it('simplifies dense collinear points', () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({ x: i, y: i * 2 }));
    expect(simplifyPath(pts, 0.5)).toHaveLength(2);
  });

  it('snaps angles', () => {
    const p = snapAngle({ x: 0, y: 0 }, { x: 100, y: 4 }, 15);
    near(p.y, 0, 4);
    near(p.x, Math.hypot(100, 4), 4);
  });
});

describe('resizing', () => {
  it('keeps the opposite corner fixed for an unrotated box', () => {
    const r = resizeFromHandle({ x: 10, y: 10, width: 100, height: 50 }, 'se', { x: 210, y: 110 });
    expect(r).toEqual({ x: 10, y: 10, width: 200, height: 100 });
  });

  it('keeps the opposite corner fixed in world space for a rotated box', () => {
    const start = { x: 0, y: 0, width: 100, height: 50, rotation: 30 };
    const corners = (b: typeof start) => boxBounds(b);
    const anchorBefore = (() => {
      const c = { x: 50, y: 25 };
      const a = { x: 0, y: 0 };
      const r = (30 * Math.PI) / 180;
      return {
        x: c.x + (a.x - c.x) * Math.cos(r) - (a.y - c.y) * Math.sin(r),
        y: c.y + (a.x - c.x) * Math.sin(r) + (a.y - c.y) * Math.cos(r),
      };
    })();
    const pointer = { x: 160, y: 90 };
    const next = resizeFromHandle(start, 'se', pointer);
    // Rebuild the nw corner of the new box and compare against the old nw corner.
    const nc = { x: next.x + next.width / 2, y: next.y + next.height / 2 };
    const r = (30 * Math.PI) / 180;
    const nw = {
      x: nc.x + (next.x - nc.x) * Math.cos(r) - (next.y - nc.y) * Math.sin(r),
      y: nc.y + (next.x - nc.x) * Math.sin(r) + (next.y - nc.y) * Math.cos(r),
    };
    near(nw.x, anchorBefore.x, 4);
    near(nw.y, anchorBefore.y, 4);
    expect(corners(start).width).toBeGreaterThan(0);
  });

  it('enforces a minimum size and preserves aspect ratio on request', () => {
    const tiny = resizeFromHandle(
      { x: 0, y: 0, width: 100, height: 100 },
      'se',
      { x: -50, y: -50 },
      { minSize: 12 },
    );
    expect(tiny.width).toBe(12);
    const locked = resizeFromHandle(
      { x: 0, y: 0, width: 200, height: 100 },
      'se',
      { x: 400, y: 120 },
      { keepAspect: true },
    );
    near(locked.width / locked.height, 2);
  });

  it('resizes symmetrically from the centre', () => {
    const r = resizeFromHandle(
      { x: 0, y: 0, width: 100, height: 100 },
      'e',
      { x: 150, y: 50 },
      { fromCenter: true },
    );
    near(r.x, -50);
    near(r.width, 200);
  });
});

describe('snapping and alignment', () => {
  it('snaps edges and centres within the threshold', () => {
    const res = computeSnap(
      { x: 103, y: 0, width: 50, height: 50 },
      [{ x: 100, y: 200, width: 80, height: 40 }],
      6,
    );
    expect(res.dx).toBe(-3);
    expect(res.guides.some((g) => g.axis === 'x' && g.pos === 100)).toBe(true);
  });

  it('does not snap beyond the threshold', () => {
    const res = computeSnap(
      { x: 120, y: 0, width: 50, height: 50 },
      [{ x: 100, y: 200, width: 80, height: 40 }],
      4,
    );
    expect(res.dx).toBe(0);
  });

  it('aligns to the shared bounds', () => {
    const rects = [
      { x: 0, y: 0, width: 20, height: 20 },
      { x: 100, y: 50, width: 40, height: 10 },
    ];
    expect(alignRects(rects, 'left').map((p) => p.x)).toEqual([0, 0]);
    expect(alignRects(rects, 'right').map((p) => p.x)).toEqual([120, 100]);
    expect(alignRects(rects, 'middle').map((p) => p.y)).toEqual([20, 25]);
  });

  it('distributes with equal gaps', () => {
    const rects = [
      { x: 0, y: 0, width: 10, height: 10 },
      { x: 20, y: 0, width: 10, height: 10 },
      { x: 90, y: 0, width: 10, height: 10 },
    ];
    expect(distributeRects(rects, 'x').map((p) => p.x)).toEqual([0, 45, 90]);
  });
});
