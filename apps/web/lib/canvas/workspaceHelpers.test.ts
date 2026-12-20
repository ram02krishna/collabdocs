import { describe, expect, it } from 'vitest';
import { blankShape, DEFAULT_STYLE } from './style';
import {
  boundsOf,
  dragBox,
  normalizeAngle,
  pickGridStep,
  specFor,
  specFromShape,
} from '../../components/canvas/workspaceHelpers';

describe('workspace helpers', () => {
  it('squares and centres drag boxes', () => {
    expect(dragBox({ x: 0, y: 0 }, { x: 40, y: 10 }, true, false)).toEqual({
      x: 0,
      y: 0,
      width: 40,
      height: 40,
    });
    expect(dragBox({ x: 50, y: 50 }, { x: 60, y: 70 }, false, true)).toEqual({
      x: 40,
      y: 30,
      width: 20,
      height: 40,
    });
  });

  it('normalises angles into (-180, 180]', () => {
    expect(normalizeAngle(190)).toBe(-170);
    expect(normalizeAngle(-190)).toBe(170);
    expect(normalizeAngle(540)).toBe(180);
  });

  it('keeps grid dots a readable distance apart at any zoom', () => {
    for (const z of [0.1, 0.3, 1, 2.5, 8]) {
      const tile = pickGridStep(z, 20) * z;
      expect(tile).toBeGreaterThanOrEqual(10);
      expect(tile).toBeLessThanOrEqual(48);
    }
  });

  it('builds kind-specific specs from the current style', () => {
    const sticky = specFor('sticky', { x: 0, y: 0, width: 170, height: 140 }, DEFAULT_STYLE);
    expect(sticky).toMatchObject({ fill: '#fef08a', fontFamily: 'hand', strokeWidth: 0 });
    const rect = specFor(
      'rect',
      { x: 0.4, y: 0.6, width: 100, height: 50 },
      { ...DEFAULT_STYLE, fill: '#fff' },
    );
    expect(rect).toMatchObject({ x: 0, y: 1, fill: '#fff', radius: 10 });
  });

  it('round-trips a shape through a spec and computes bounds', () => {
    const shape = blankShape({ kind: 'rect', x: 10, y: 20, width: 30, height: 40, text: 'hi' });
    const spec = specFromShape(shape);
    expect(spec).toMatchObject({ kind: 'rect', x: 10, text: 'hi' });
    expect(spec).not.toHaveProperty('zIndex');
    expect(
      boundsOf([shape, blankShape({ kind: 'rect', id: 'b', x: 100, y: 0, width: 10, height: 10 })]),
    ).toEqual({
      x: 10,
      y: 0,
      width: 100,
      height: 60,
    });
  });
});
