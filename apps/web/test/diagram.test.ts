import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDiagram, layerNodes, type DiagramData } from '../lib/canvas/diagram';

const data: DiagramData = {
  nodes: [
    { id: 'a', label: 'Start', kind: 'ellipse' },
    { id: 'b', label: 'Password ok?', kind: 'diamond' },
    { id: 'c', label: 'Dashboard', kind: 'rect' },
  ],
  edges: [
    { source: 'a', target: 'b', label: '' },
    { source: 'b', target: 'c', label: 'yes' },
    { source: 'b', target: 'a', label: 'no' },
  ],
};

test('lays out a flow with a loop top to bottom', () => {
  assert.deepEqual(
    ['a', 'b', 'c'].map((id) => layerNodes(data).get(id)),
    [0, 1, 2],
  );
});

test('makes a shape per node, an arrow per edge and text for labels', () => {
  const shapes = buildDiagram(data);
  assert.equal(shapes.filter((s) => s.kind === 'arrow').length, 3);
  assert.equal(shapes.filter((s) => s.kind === 'text').length, 2);
  assert.ok(shapes.every((s) => Number.isFinite(s.x) && Number.isFinite(s.y)));
});
