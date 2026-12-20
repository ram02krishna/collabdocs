import { describe, expect, it } from 'vitest';
import { blankShape } from './style';
import { boxFromWorldPoints } from './geometry';
import { hitHandle, selectionFrame } from './handles';

const vp = { x: 0, y: 0, zoom: 1 };

describe('selection frame', () => {
  it('gives eight resize handles and a rotation handle for a box', () => {
    const f = selectionFrame(
      [blankShape({ kind: 'rect', x: 10, y: 10, width: 100, height: 50 })],
      vp,
      true,
    )!;
    expect(f.mode).toBe('single');
    expect(f.handles.filter((h) => h.target.kind === 'resize')).toHaveLength(8);
    const rot = f.handles.find((h) => h.target.kind === 'rotate')!;
    expect(rot.pos.x).toBeCloseTo(60);
    expect(rot.pos.y).toBeCloseTo(10 - 26);
  });

  it('only offers horizontal handles for text boxes', () => {
    const f = selectionFrame([blankShape({ kind: 'text', width: 100, height: 30 })], vp, true)!;
    const resize = f.handles.filter((h) => h.target.kind === 'resize');
    expect(resize).toHaveLength(2);
  });

  it('offers vertex handles for lines and none when locked or read-only', () => {
    const box = boxFromWorldPoints([
      { x: 0, y: 0 },
      { x: 80, y: 40 },
    ]);
    const line = blankShape({ kind: 'line', ...box });
    expect(selectionFrame([line], vp, true)!.handles).toHaveLength(2);
    expect(selectionFrame([{ ...line, locked: true }], vp, true)!.handles).toHaveLength(0);
    expect(selectionFrame([line], vp, false)!.handles).toHaveLength(0);
  });

  it('frames a group by its union bounds without rotation', () => {
    const f = selectionFrame(
      [
        blankShape({ kind: 'rect', x: 0, y: 0, width: 10, height: 10 }),
        blankShape({ kind: 'rect', id: 'b', x: 90, y: 40, width: 10, height: 10 }),
      ],
      vp,
      true,
    )!;
    expect(f.mode).toBe('group');
    expect(f.handles.some((h) => h.target.kind === 'rotate')).toBe(false);
    expect(f.outline[2]).toEqual({ x: 100, y: 50 });
  });

  it('hits the nearest handle within the radius', () => {
    const f = selectionFrame(
      [blankShape({ kind: 'rect', x: 0, y: 0, width: 100, height: 100 })],
      vp,
      true,
    )!;
    const hit = hitHandle(f.handles, { x: 103, y: 102 })!;
    expect(hit.target).toEqual({ kind: 'resize', handle: 'se' });
    expect(hitHandle(f.handles, { x: 30, y: 30 })).toBeNull();
  });
});
