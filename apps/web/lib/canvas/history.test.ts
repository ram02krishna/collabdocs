import { CanvasDoc, type CanvasShape } from '@collabdocs/crdt';
import { describe, expect, it } from 'vitest';
import {
  applyChanges,
  diffSnapshots,
  HistoryStack,
  snapshotShapes,
  type ChangeSink,
} from './history';

const base = { id: 's1', kind: 'rect' as const, x: 0, y: 0, width: 100, height: 80, zIndex: 'V' };

function sinkFor(doc: CanvasDoc): ChangeSink {
  return {
    update: (id, patch) => void doc.updateShape(id, patch),
    remove: (id) => void doc.deleteShape(id),
    restore: (id) => void doc.restoreShape(id),
  };
}

const snap = (doc: CanvasDoc) => snapshotShapes(doc.getShapes());

describe('history', () => {
  it('diffs only the changed fields', () => {
    const doc = new CanvasDoc('a');
    doc.createShape(base);
    const before = snap(doc);
    doc.updateShape('s1', { x: 40, fill: '#fff' });
    const changes = diffSnapshots(before, snap(doc));
    expect(changes).toHaveLength(1);
    expect(changes[0]!.before).toEqual({ x: 0, fill: '#fef08a' });
    expect(changes[0]!.after).toEqual({ x: 40, fill: '#fff' });
  });

  it('undoes and redoes an update', () => {
    const doc = new CanvasDoc('a');
    doc.createShape(base);
    const before = snap(doc);
    doc.updateShape('s1', { x: 40 });
    const changes = diffSnapshots(before, snap(doc));
    applyChanges(changes, 'undo', sinkFor(doc));
    expect(doc.getShapes()[0]!.x).toBe(0);
    applyChanges(changes, 'redo', sinkFor(doc));
    expect(doc.getShapes()[0]!.x).toBe(40);
  });

  it('undoes a creation by deleting and redoes it by restoring', () => {
    const doc = new CanvasDoc('a');
    const before = snap(doc);
    doc.createShape({ ...base, fill: '#abc' });
    const changes = diffSnapshots(before, snap(doc));
    expect(changes[0]!.before).toBeNull();
    applyChanges(changes, 'undo', sinkFor(doc));
    expect(doc.getShapes()).toHaveLength(0);
    applyChanges(changes, 'redo', sinkFor(doc));
    const shapes: CanvasShape[] = doc.getShapes();
    expect(shapes).toHaveLength(1);
    expect(shapes[0]!.fill).toBe('#abc');
  });

  it('undoes a deletion', () => {
    const doc = new CanvasDoc('a');
    doc.createShape(base);
    const before = snap(doc);
    doc.deleteShape('s1');
    const changes = diffSnapshots(before, snap(doc));
    applyChanges(changes, 'undo', sinkFor(doc));
    expect(doc.getShapes()).toHaveLength(1);
    applyChanges(changes, 'redo', sinkFor(doc));
    expect(doc.getShapes()).toHaveLength(0);
  });

  it('coalesces rapid edits with the same key and clears redo on new work', () => {
    const stack = new HistoryStack(100, 500);
    const change = (b: number, a: number) => [
      { id: 's1', before: { opacity: b }, after: { opacity: a } },
    ];
    stack.record({ label: 'opacity', coalesceKey: 'op', changes: change(100, 80) }, 1000);
    stack.record({ label: 'opacity', coalesceKey: 'op', changes: change(80, 60) }, 1200);
    const entry = stack.popUndo()!;
    expect(entry.changes[0]).toEqual({
      id: 's1',
      before: { opacity: 100 },
      after: { opacity: 60 },
    });
    expect(stack.canRedo).toBe(true);
    stack.record({ label: 'other', changes: change(1, 2) }, 5000);
    expect(stack.canRedo).toBe(false);
  });

  it('does not coalesce outside the time window', () => {
    const stack = new HistoryStack(100, 500);
    const c = [{ id: 's1', before: { x: 0 }, after: { x: 1 } }];
    stack.record({ label: 'a', coalesceKey: 'k', changes: c }, 1000);
    stack.record({ label: 'a', coalesceKey: 'k', changes: c }, 3000);
    expect(stack.popUndo()).not.toBeNull();
    expect(stack.popUndo()).not.toBeNull();
    expect(stack.canUndo).toBe(false);
  });

  it('caps the stack', () => {
    const stack = new HistoryStack(3);
    for (let i = 0; i < 6; i += 1) {
      stack.record(
        { label: String(i), changes: [{ id: 's', before: { x: i }, after: { x: i + 1 } }] },
        i * 10_000,
      );
    }
    let count = 0;
    while (stack.popUndo()) count += 1;
    expect(count).toBe(3);
  });
});
