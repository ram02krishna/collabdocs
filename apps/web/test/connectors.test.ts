import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bindingAt, resolveConnectors } from '../lib/canvas/connectors';
import { pathMiddle, pathPoints, worldPoints } from '../lib/canvas/geometry';
import { blankShape } from '../lib/canvas/style';
import { withGroups } from '../lib/canvas/tools';
import { flipPatches } from '../lib/canvas/flip';

const box = (id: string, x: number) => blankShape({ kind: 'rect', id, x, y: 0 });
const arrow = blankShape({
  kind: 'arrow',
  id: 'c',
  points: '[[0,0],[1,1]]',
  startBinding: 'a|auto',
  endBinding: 'b|auto',
});
const ends = (bx: number) =>
  worldPoints(resolveConnectors([box('a', 0), box('b', bx), arrow])[2]!).map((p) =>
    Math.round(p.x),
  );

test('a bound arrow stretches and shrinks with its elements', () => {
  assert.deepEqual(ends(300), [106, 294]);
  assert.deepEqual(ends(500), [106, 494]);
});

test('the arrow switches sides when an element moves across', () => {
  assert.deepEqual(ends(-300), [-6, -194]);
});

test('dropping on an anchor pins it, elsewhere stays automatic', () => {
  assert.equal(bindingAt([box('a', 0)], { x: 100, y: 50 }, 14), 'a|right');
  assert.equal(bindingAt([box('a', 0)], { x: 40, y: 30 }, 14), 'a|auto');
  assert.equal(bindingAt([box('a', 0)], { x: 400, y: 30 }, 14), '');
});

test('an end stays at any spot on the border and follows the element', () => {
  const binding = bindingAt([box('a', 0)], { x: 100, y: 75 }, 14);
  assert.equal(binding, 'a|@1,0.75');
  const bound = { ...arrow, startBinding: binding, endBinding: '' };
  const start = worldPoints(resolveConnectors([box('a', 20), bound])[1]!)[0]!;
  assert.deepEqual([Math.round(start.x), Math.round(start.y)], [126, 75]);
});

test('binding follows the drawn outline, not the bounding box', () => {
  const diamond = blankShape({ kind: 'diamond', id: 'd', x: 0, y: 0 });
  const { width: w, height: h } = diamond;
  assert.equal(bindingAt([diamond], { x: w * 0.75, y: h * 0.25 }, 6), 'd|@0.75,0.25');
  assert.equal(bindingAt([diamond], { x: w - 1, y: 1 }, 6), '');
});

test('a curved path passes through its points and can be clicked', () => {
  const pts = [
    { x: 0, y: 0 },
    { x: 50, y: 50 },
    { x: 100, y: 0 },
  ];
  const path = pathPoints('curve', pts);
  assert.deepEqual(path[16], pts[1]);
  assert.deepEqual(path.at(-1), pts[2]);
  assert.equal(pathPoints('', pts), pts);
});

test('a label sits halfway along the path', () => {
  const pts = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ];
  assert.deepEqual(pathMiddle(pts), { x: 100, y: 0 });
});

test('picking one member of a group picks all of it', () => {
  const grouped = (id: string, groupId: string) => blankShape({ kind: 'rect', id, groupId });
  const shapes = [grouped('a', 'g'), grouped('b', 'g'), grouped('c', ''), grouped('d', '')];
  assert.deepEqual(withGroups(['a'], shapes), ['a', 'b']);
  assert.deepEqual(withGroups(['c'], shapes), ['c']);
});

test('flipping mirrors positions, points and pinned anchors', () => {
  const target = box('a', 0);
  const line = blankShape({
    kind: 'arrow',
    id: 'c',
    x: 200,
    width: 100,
    points: '[[0,0],[1,1]]',
    startBinding: 'a|@1,0.25',
    endBinding: 'other|auto',
  });
  const [first, second] = flipPatches([target, line], 'x');
  assert.equal(first!.patch.x, 300 - target.width);
  assert.equal(second!.patch.x, 0);
  assert.equal(second!.patch.points, '[[1,0],[0,1]]');
  assert.equal(second!.patch.startBinding, 'a|@0,0.25');
  assert.equal(second!.patch.endBinding, '');
});
