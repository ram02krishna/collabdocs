import { describe, expect, it } from 'vitest';
import { CanvasDoc } from './canvasDoc.js';

const base = {
  id: 's1',
  kind: 'rect' as const,
  x: 10,
  y: 10,
  width: 100,
  height: 80,
  fill: '#fff',
  text: 'a',
  zIndex: 'V',
};

function exchange(
  a: CanvasDoc,
  b: CanvasDoc,
  opsA: ReturnType<CanvasDoc['updateShape']>,
  opsB: typeof opsA,
) {
  a.applyOps(opsB);
  b.applyOps(opsA);
}

describe('CanvasDoc LWW convergence', () => {
  it('converges when concurrent writers have distinct client ids', () => {
    const a = new CanvasDoc('user-1:aaaa');
    const b = new CanvasDoc('user-1:bbbb');
    b.applyOps(a.createShape(base));
    exchange(a, b, a.updateShape('s1', { x: 111 }), b.updateShape('s1', { x: 222 }));
    expect(a.getShapes()[0]!.x).toBe(b.getShapes()[0]!.x);
  });

  it('documents why client ids must be unique per session: identical ids can diverge', () => {
    // Regression guard for the multi-tab bug: the web client now appends a per-session suffix.
    const a = new CanvasDoc('user-1');
    const b = new CanvasDoc('user-1');
    b.applyOps(a.createShape(base));
    exchange(a, b, a.updateShape('s1', { x: 111 }), b.updateShape('s1', { x: 222 }));
    expect(a.getShapes()[0]!.x).not.toBe(b.getShapes()[0]!.x);
  });

  it('applies ops idempotently and in any order', () => {
    const a = new CanvasDoc('u:a');
    const ops = [
      ...a.createShape(base),
      ...a.updateShape('s1', { text: 'b' }),
      ...a.deleteShape('s1'),
    ];
    const b = new CanvasDoc('u:b');
    const c = new CanvasDoc('u:c');
    b.applyOps(ops);
    b.applyOps(ops);
    c.applyOps([...ops].reverse());
    expect(b.getShapes()).toEqual(c.getShapes());
    expect(b.getShapes()).toHaveLength(0);
  });
});

describe('CanvasDoc extended shape model', () => {
  it('fills defaults for documents written before the style fields existed', () => {
    const doc = new CanvasDoc('u:a');
    doc.createShape(base);
    const shape = doc.getShapes()[0]!;
    expect(shape).toMatchObject({
      stroke: 'auto',
      strokeWidth: 2,
      strokeStyle: 'solid',
      opacity: 100,
      rotation: 0,
      locked: false,
      points: '',
      src: '',
    });
    expect(shape.radius).toBe(10);
  });

  it('merges concurrent edits to different style fields without conflict', () => {
    const a = new CanvasDoc('u:a');
    const b = new CanvasDoc('u:b');
    b.applyOps(a.createShape(base));
    const opsA = a.updateShape('s1', { stroke: '#ff0000', rotation: 45 });
    const opsB = b.updateShape('s1', { opacity: 40, locked: true });
    a.applyOps(opsB);
    b.applyOps(opsA);
    expect(a.getShapes()).toEqual(b.getShapes());
    expect(a.getShapes()[0]).toMatchObject({
      stroke: '#ff0000',
      rotation: 45,
      opacity: 40,
      locked: true,
    });
  });

  it('restores a deleted shape with a later timestamp', () => {
    const a = new CanvasDoc('u:a');
    const b = new CanvasDoc('u:b');
    const ops = [...a.createShape(base), ...a.deleteShape('s1'), ...a.restoreShape('s1')];
    b.applyOps(ops);
    expect(a.getShapes()).toHaveLength(1);
    expect(b.getShapes()).toEqual(a.getShapes());
  });

  it('sanitises out-of-range or malformed values from remote peers', () => {
    const doc = new CanvasDoc('u:a');
    doc.createShape(base);
    doc.applyOps([
      { shapeId: 's1', field: 'opacity', value: 900, ts: { lamport: 99, clientId: 'x' } },
      { shapeId: 's1', field: 'strokeStyle', value: 'wavy', ts: { lamport: 99, clientId: 'x' } },
      { shapeId: 's1', field: 'x', value: Number.NaN, ts: { lamport: 99, clientId: 'x' } },
    ]);
    const shape = doc.getShapes()[0]!;
    expect(shape.opacity).toBe(100);
    expect(shape.strokeStyle).toBe('solid');
    expect(shape.x).toBe(100);
  });
});
