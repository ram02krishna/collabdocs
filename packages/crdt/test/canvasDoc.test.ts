import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CanvasDoc } from '../src/canvasDoc.js';

test('replicas converge whatever order concurrent ops arrive in', () => {
  const a = new CanvasDoc('a');
  const b = new CanvasDoc('b');
  b.applyOps(a.createShape({ id: 's', kind: 'rect', zIndex: 'V' }));

  const fromA = a.updateShape('s', { x: 10 });
  const fromB = b.updateShape('s', { x: 20 });
  a.applyOps(fromB);
  b.applyOps(fromA);

  assert.deepEqual(a.getShapes(), b.getShapes());
});

test('a later delete hides the shape', () => {
  const doc = new CanvasDoc('a');
  doc.createShape({ id: 's', kind: 'rect', zIndex: 'V' });
  doc.deleteShape('s');
  assert.equal(doc.getShapes().length, 0);
});
