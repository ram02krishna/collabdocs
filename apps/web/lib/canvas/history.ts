import type { CanvasShape, CanvasShapePatch } from '@collabdocs/crdt';

/** Every field that undo/redo tracks (everything except identity and the delete tombstone). */
export type TrackedFields = Omit<CanvasShape, 'id' | 'deleted'>;

/**
 * One shape's change. `before`/`after` hold only the fields that differ, except when the shape
 * did not exist on that side (`null`), in which case the other side holds the full field set.
 */
export interface ShapeChange {
  id: string;
  before: Partial<TrackedFields> | null;
  after: Partial<TrackedFields> | null;
}

export interface HistoryEntry {
  label: string;
  changes: ShapeChange[];
  /** Entries with the same key recorded within the window merge (slider drags, nudges). */
  coalesceKey?: string;
  at: number;
}

const FIELDS: Array<keyof TrackedFields> = [
  'kind',
  'x',
  'y',
  'width',
  'height',
  'fill',
  'text',
  'zIndex',
  'stroke',
  'strokeWidth',
  'strokeStyle',
  'opacity',
  'rotation',
  'radius',
  'fontSize',
  'fontFamily',
  'textAlign',
  'color',
  'points',
  'src',
  'locked',
  'name',
  'startBinding',
  'endBinding',
  'startHead',
  'endHead',
  'groupId',
];

export function pickFields(shape: CanvasShape): TrackedFields {
  const out: Record<string, unknown> = {};
  for (const f of FIELDS) out[f] = shape[f];
  return out as unknown as TrackedFields;
}

export function snapshotShapes(shapes: CanvasShape[]): Map<string, CanvasShape> {
  return new Map(shapes.map((s) => [s.id, s]));
}

/** Compares two snapshots (optionally restricted to `ids`) and returns what changed. */
export function diffSnapshots(
  before: Map<string, CanvasShape>,
  after: Map<string, CanvasShape>,
  ids?: Iterable<string>,
): ShapeChange[] {
  const keys = ids ? new Set(ids) : new Set([...before.keys(), ...after.keys()]);
  const changes: ShapeChange[] = [];
  for (const id of keys) {
    const a = before.get(id) ?? null;
    const b = after.get(id) ?? null;
    if (!a && !b) continue;
    if (!a && b) {
      changes.push({ id, before: null, after: pickFields(b) });
    } else if (a && !b) {
      changes.push({ id, before: pickFields(a), after: null });
    } else if (a && b) {
      const beforePatch: Record<string, unknown> = {};
      const afterPatch: Record<string, unknown> = {};
      for (const f of FIELDS) {
        if (a[f] !== b[f]) {
          beforePatch[f] = a[f];
          afterPatch[f] = b[f];
        }
      }
      if (Object.keys(afterPatch).length > 0) {
        changes.push({
          id,
          before: beforePatch as Partial<TrackedFields>,
          after: afterPatch as Partial<TrackedFields>,
        });
      }
    }
  }
  return changes;
}

export interface ChangeSink {
  update(id: string, patch: CanvasShapePatch): void;
  remove(id: string): void;
  restore(id: string): void;
}

/** Writes either side of each change through the sink. */
export function applyChanges(
  changes: ShapeChange[],
  direction: 'undo' | 'redo',
  sink: ChangeSink,
): string[] {
  const touched: string[] = [];
  for (const change of changes) {
    const target = direction === 'undo' ? change.before : change.after;
    const other = direction === 'undo' ? change.after : change.before;
    if (target === null) {
      sink.remove(change.id);
      continue;
    }
    if (other === null) sink.restore(change.id);
    sink.update(change.id, target as CanvasShapePatch);
    touched.push(change.id);
  }
  return touched;
}

function mergeChanges(prev: ShapeChange[], next: ShapeChange[]): ShapeChange[] {
  const byId = new Map(prev.map((c) => [c.id, { ...c }]));
  for (const c of next) {
    const existing = byId.get(c.id);
    if (!existing) {
      byId.set(c.id, c);
      continue;
    }
    byId.set(c.id, {
      id: c.id,
      before:
        existing.before === null || c.before === null
          ? existing.before
          : { ...c.before, ...existing.before },
      after:
        c.after === null || existing.after === null ? c.after : { ...existing.after, ...c.after },
    });
  }
  // Drop no-ops (a value dragged away and back again).
  return [...byId.values()].filter((c) => {
    if (c.before === null || c.after === null) return true;
    return Object.keys(c.after).some(
      (k) => (c.after as Record<string, unknown>)[k] !== (c.before as Record<string, unknown>)[k],
    );
  });
}

export class HistoryStack {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];

  constructor(
    private readonly limit = 100,
    private readonly coalesceMs = 700,
  ) {}

  record(entry: Omit<HistoryEntry, 'at'>, now = Date.now()): void {
    if (entry.changes.length === 0) return;
    const last = this.undoStack[this.undoStack.length - 1];
    this.redoStack = [];
    if (
      last &&
      entry.coalesceKey &&
      last.coalesceKey === entry.coalesceKey &&
      now - last.at <= this.coalesceMs
    ) {
      last.changes = mergeChanges(last.changes, entry.changes);
      last.at = now;
      if (last.changes.length === 0) this.undoStack.pop();
      return;
    }
    this.undoStack.push({ ...entry, at: now });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  popUndo(): HistoryEntry | null {
    const entry = this.undoStack.pop() ?? null;
    if (entry) this.redoStack.push(entry);
    return entry;
  }

  popRedo(): HistoryEntry | null {
    const entry = this.redoStack.pop() ?? null;
    if (entry) this.undoStack.push(entry);
    return entry;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
