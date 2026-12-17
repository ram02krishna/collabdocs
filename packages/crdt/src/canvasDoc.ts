export type CanvasShapeKind = 'rect' | 'ellipse' | 'sticky' | 'text';

export interface LamportTs {
  lamport: number;
  clientId: string;
}

export interface CanvasShape {
  id: string;
  kind: CanvasShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  fill: string;
  text: string;
  zIndex: string;
  deleted: boolean;
}

export type CanvasField = Exclude<keyof CanvasShape, 'id'>;

export interface CanvasLwwRegister {
  value: unknown;
  ts: LamportTs;
}

export interface CanvasOp {
  shapeId: string;
  field: CanvasField;
  value: unknown;
  ts: LamportTs;
}

export type CanvasRegisterMap = Record<string, CanvasLwwRegister>;

const CANVAS_FIELDS: readonly CanvasField[] = [
  'kind',
  'x',
  'y',
  'width',
  'height',
  'fill',
  'text',
  'zIndex',
  'deleted',
];

export function compareLamportTs(a: LamportTs, b: LamportTs): number {
  if (a.lamport !== b.lamport) {
    return a.lamport - b.lamport;
  }
  if (a.clientId < b.clientId) return -1;
  if (a.clientId > b.clientId) return 1;
  return 0;
}

export function makeRegisterKey(shapeId: string, field: CanvasField): string {
  return `${shapeId}:${field}`;
}

export function parseRegisterKey(key: string): { shapeId: string; field: CanvasField } | null {
  const sep = key.lastIndexOf(':');
  if (sep <= 0) return null;
  const shapeId = key.slice(0, sep);
  const field = key.slice(sep + 1) as CanvasField;
  if (!CANVAS_FIELDS.includes(field)) return null;
  return { shapeId, field };
}

/**
 * Last-Write-Wins Element-Map CRDT with per-field Lamport timestamps.
 * Concurrent edits to different properties (e.g. position vs. text) merge cleanly,
 * and ties break deterministically by clientId so all replicas converge identically.
 */
export class CanvasDoc {
  private lamport = 0;
  private readonly registers = new Map<string, CanvasLwwRegister>();

  constructor(public readonly clientId: string) {}

  private nextTs(): LamportTs {
    this.lamport += 1;
    return { lamport: this.lamport, clientId: this.clientId };
  }

  private observeLamport(remoteLamport: number): void {
    if (remoteLamport > this.lamport) {
      this.lamport = remoteLamport;
    }
  }

  private writeFields(shapeId: string, fields: Partial<Record<CanvasField, unknown>>): CanvasOp[] {
    const ops: CanvasOp[] = [];
    for (const field of CANVAS_FIELDS) {
      if (!(field in fields)) continue;
      const value = fields[field];
      if (value === undefined) continue;
      const ts = this.nextTs();
      const op: CanvasOp = { shapeId, field, value, ts };
      this.registers.set(makeRegisterKey(shapeId, field), { value, ts });
      ops.push(op);
    }
    return ops;
  }

  createShape(shape: Omit<CanvasShape, 'deleted'>): CanvasOp[] {
    return this.writeFields(shape.id, { ...shape, deleted: false });
  }

  updateShape(shapeId: string, patch: Partial<Omit<CanvasShape, 'id' | 'deleted'>>): CanvasOp[] {
    return this.writeFields(shapeId, patch);
  }

  deleteShape(shapeId: string): CanvasOp[] {
    return this.writeFields(shapeId, { deleted: true });
  }

  applyOp(op: CanvasOp): boolean {
    if (!CANVAS_FIELDS.includes(op.field)) return false;
    this.observeLamport(op.ts.lamport);
    const key = makeRegisterKey(op.shapeId, op.field);
    const existing = this.registers.get(key);
    if (!existing || compareLamportTs(op.ts, existing.ts) > 0) {
      this.registers.set(key, { value: op.value, ts: op.ts });
      return true;
    }
    return false;
  }

  applyOps(ops: readonly CanvasOp[]): CanvasOp[] {
    const applied: CanvasOp[] = [];
    for (const op of ops) {
      if (this.applyOp(op)) {
        applied.push(op);
      }
    }
    return applied;
  }

  mergeSnapshot(snapshot: CanvasRegisterMap): CanvasOp[] {
    const changed: CanvasOp[] = [];
    for (const [key, reg] of Object.entries(snapshot)) {
      const parsed = parseRegisterKey(key);
      if (!parsed) continue;
      const op: CanvasOp = {
        shapeId: parsed.shapeId,
        field: parsed.field,
        value: reg.value,
        ts: reg.ts,
      };
      if (this.applyOp(op)) {
        changed.push(op);
      }
    }
    return changed;
  }

  exportSnapshot(): CanvasRegisterMap {
    const out: CanvasRegisterMap = {};
    for (const [k, v] of this.registers.entries()) {
      out[k] = v;
    }
    return out;
  }

  getAllOps(): CanvasOp[] {
    const ops: CanvasOp[] = [];
    for (const [key, reg] of this.registers.entries()) {
      const parsed = parseRegisterKey(key);
      if (!parsed) continue;
      ops.push({
        shapeId: parsed.shapeId,
        field: parsed.field,
        value: reg.value,
        ts: reg.ts,
      });
    }
    return ops;
  }

  getShapes(): CanvasShape[] {
    const grouped = new Map<string, Partial<CanvasShape>>();
    for (const [key, reg] of this.registers.entries()) {
      const parsed = parseRegisterKey(key);
      if (!parsed) continue;
      let shape = grouped.get(parsed.shapeId);
      if (!shape) {
        shape = { id: parsed.shapeId };
        grouped.set(parsed.shapeId, shape);
      }
      (shape as Record<string, unknown>)[parsed.field] = reg.value;
    }

    const active: CanvasShape[] = [];
    for (const s of grouped.values()) {
      if (s.deleted === true) continue;
      if (typeof s.kind !== 'string') continue;
      active.push({
        id: s.id!,
        kind: s.kind as CanvasShapeKind,
        x: typeof s.x === 'number' ? s.x : 100,
        y: typeof s.y === 'number' ? s.y : 100,
        width: typeof s.width === 'number' ? s.width : 160,
        height: typeof s.height === 'number' ? s.height : 100,
        fill: typeof s.fill === 'string' ? s.fill : '#fef08a',
        text: typeof s.text === 'string' ? s.text : '',
        zIndex: typeof s.zIndex === 'string' ? s.zIndex : 'V',
        deleted: false,
      });
    }

    active.sort((a, b) => {
      if (a.zIndex < b.zIndex) return -1;
      if (a.zIndex > b.zIndex) return 1;
      if (a.id < b.id) return -1;
      if (a.id > b.id) return 1;
      return 0;
    });
    return active;
  }
}
