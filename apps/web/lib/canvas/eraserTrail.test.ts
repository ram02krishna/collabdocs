import { describe, expect, it } from 'vitest';
import { buildEraserTrailPath, ERASER_TRAIL_MS } from './eraserTrail';

describe('buildEraserTrailPath', () => {
  it('returns null when empty or when all points have expired', () => {
    expect(buildEraserTrailPath([], 1000)).toBeNull();
    expect(buildEraserTrailPath([{ x: 10, y: 10, t: 500 }], 500 + ERASER_TRAIL_MS)).toBeNull();
  });

  it('builds a circular path for a single fresh point and a tapering ribbon for a stroke', () => {
    const dot = buildEraserTrailPath([{ x: 50, y: 60, t: 1000 }], 1020);
    expect(dot).toMatch(/^M /);
    expect(dot).toContain(' a ');

    const ribbon = buildEraserTrailPath(
      [
        { x: 10, y: 10, t: 900 },
        { x: 30, y: 20, t: 950 },
        { x: 60, y: 35, t: 1000 },
      ],
      1020,
    );
    expect(ribbon).toMatch(/^M /);
    expect(ribbon).toContain(' L ');
    expect(ribbon).toContain(' A ');
    expect(ribbon).toMatch(/Z$/);
  });
});
