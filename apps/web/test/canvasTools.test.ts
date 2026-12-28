import assert from 'node:assert/strict';
import test from 'node:test';
import { recognizeShape } from '../lib/canvas/recognize';
import { lassoHits, parseEmbed, withFrameChildren } from '../lib/canvas/tools';

type P = { x: number; y: number };
/** Walks a polyline in small, slightly wobbly steps, like a hand-drawn stroke. */
const stroke = (corners: P[]) =>
  corners.slice(1).flatMap((b, i) => {
    const a = corners[i]!;
    return Array.from({ length: 20 }, (_, k) => ({
      x: a.x + ((b.x - a.x) * k) / 20 + Math.sin(k) * 1.5,
      y: a.y + ((b.y - a.y) * k) / 20 + Math.cos(k) * 1.5,
    }));
  });
const p = (x: number, y: number) => ({ x, y });

test('draw to shape recognises the basic shapes', () => {
  const kind = (pts: P[]) => recognizeShape(pts)?.kind ?? null;
  assert.equal(kind(stroke([p(0, 0), p(200, 0), p(200, 120), p(0, 120), p(0, 0)])), 'rect');
  assert.equal(kind(stroke([p(100, 0), p(200, 80), p(100, 160), p(0, 80), p(100, 0)])), 'diamond');
  assert.equal(kind(stroke([p(100, 0), p(200, 170), p(0, 170), p(100, 0)])), 'triangle');
  const oval = Array.from({ length: 80 }, (_, i) =>
    p(100 * Math.cos((i / 80) * Math.PI * 2), 60 * Math.sin((i / 80) * Math.PI * 2)),
  );
  assert.equal(kind(oval), 'ellipse');
  assert.equal(kind(stroke([p(0, 0), p(200, 10)])), 'line');
  assert.equal(kind(stroke([p(0, 0), p(200, 0), p(170, -25), p(200, 0), p(170, 25)])), 'arrow');
  assert.equal(kind(stroke([p(0, 0), p(60, 90), p(90, 10), p(150, 100), p(200, 0)])), null);
});

const box = (id: string, x: number, y: number, extra: object = {}) =>
  ({ id, kind: 'rect', x, y, width: 20, height: 20, rotation: 0, points: '', ...extra }) as never;

test('frames carry only the shapes fully inside them', () => {
  const shapes = [
    box('f', 0, 0, { kind: 'frame', width: 100, height: 100 }),
    box('in', 10, 10),
    box('edge', 90, 90),
    box('locked', 40, 40, { locked: true }),
  ];
  assert.deepEqual(withFrameChildren(['f'], shapes), ['f', 'in']);
});

test('lasso selects enclosed shapes only', () => {
  const loop = [p(0, 0), p(50, 0), p(50, 50), p(0, 50)];
  assert.deepEqual(lassoHits([box('a', 10, 10), box('b', 40, 40)], loop), ['a']);
});

test('embeds accept web links and reject script URLs', () => {
  assert.equal(
    parseEmbed('https://youtu.be/dQw4w9WgXcQ')?.frameUrl,
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
  );
  assert.equal(parseEmbed('https://example.com/page')?.frameUrl, null);
  assert.equal(parseEmbed('javascript:alert(1)'), null);
  assert.equal(parseEmbed('two words.com'), null);
});
