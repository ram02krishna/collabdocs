// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { blankShape, pickRandomStyleColors, RANDOM_COLOR_PAIRS } from './style';
import { boardBackground, buildExportSvgString, computeExportBounds } from './export';

describe('canvas export and random color helpers', () => {
  it('picks a random harmonious color pair distinct from the excluded fill', () => {
    const exclude = RANDOM_COLOR_PAIRS[0]!.fill;
    for (let i = 0; i < 20; i += 1) {
      const pair = pickRandomStyleColors(exclude);
      expect(RANDOM_COLOR_PAIRS).toContainEqual(pair);
      expect(pair.fill).not.toBe(exclude);
    }
  });

  it('computes board backgrounds for clean, sketch, and chalkboard modes', () => {
    expect(boardBackground('clean', false)).toBe('#ffffff');
    expect(boardBackground('clean', true)).toBe('#121212');
    expect(boardBackground('sketch', false)).toBe('#fbf8f1');
    expect(boardBackground('chalkboard', false)).toBe('#35684e');
    expect(boardBackground('chalkboard', true)).toBe('#35684e');
  });

  it('computes padded bounding box and serializes standalone SVG', () => {
    const shapes = [
      blankShape({ id: 'a', kind: 'rect', x: 100, y: 50, width: 120, height: 80 }),
      blankShape({ id: 'b', kind: 'ellipse', x: 300, y: 200, width: 100, height: 60 }),
    ];
    expect(computeExportBounds(shapes, 20)).toEqual({
      x: 80,
      y: 30,
      width: 340,
      height: 250,
    });

    const svgNS = 'http://www.w3.org/2000/svg';
    const root = document.createElementNS(svgNS, 'svg');
    const defs = document.createElementNS(svgNS, 'defs');
    const world = document.createElementNS(svgNS, 'g');
    const rect = document.createElementNS(svgNS, 'rect');
    rect.setAttribute('width', '120');
    rect.setAttribute('height', '80');
    world.appendChild(rect);
    root.appendChild(defs);
    root.appendChild(world);

    const out = buildExportSvgString(root, shapes, {
      background: '#1b3328',
      monochrome: true,
      padding: 20,
    });
    expect(out.width).toBe(340);
    expect(out.height).toBe(250);
    expect(out.svg).toContain('viewBox="80 30 340 250"');
    expect(out.svg).toContain('fill="#1b3328"');
    expect(out.svg).toContain('grayscale(100%)');
  });
});
