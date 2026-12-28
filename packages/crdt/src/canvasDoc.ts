export type CanvasShapeKind =
  | 'rect'
  | 'ellipse'
  | 'sticky'
  | 'text'
  | 'diamond'
  | 'line'
  | 'arrow'
  | 'draw'
  | 'shape'
  | 'icon'
  | 'image'
  | 'frame'
  | 'embed';

export type CanvasStrokeStyle = 'solid' | 'dashed' | 'dotted';
export type CanvasTextAlign = 'left' | 'center' | 'right';
export type CanvasFontFamily = 'sans' | 'hand' | 'serif' | 'mono';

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
  /** CSS colour, or `transparent`. */
  fill: string;
  text: string;
  zIndex: string;
  deleted: boolean;
  /** CSS colour, or `auto` (follows the theme's ink colour). */
  stroke: string;
  strokeWidth: number;
  strokeStyle: CanvasStrokeStyle;
  /** 0–100. */
  opacity: number;
  /** Degrees, clockwise, around the centre of the box. */
  rotation: number;
  /** Corner radius for rectangles and sticky notes. */
  radius: number;
  fontSize: number;
  fontFamily: CanvasFontFamily;
  textAlign: CanvasTextAlign;
  /** Text colour, or `auto`. */
  color: string;
  /** Line, arrow and freehand points as JSON `[[x, y], …]`, normalised to the 0–1 box. */
  points: string;
  /** Kind-specific payload: shape variant, `lucide:<Icon>` or `obj:<storage key>`. */
  src: string;
  locked: boolean;
  /** Optional layer name shown in the layers panel. */
  name: string;
  /** `<shapeId>|<side|auto>` for a connected arrow end, or ''. */
  startBinding: string;
  endBinding: string;
  /** `none|arrow|triangle|dot` for lines and arrows; '' means the kind's default. */
  startHead: string;
  endHead: string;
  /** Elements sharing a non-empty id are selected and moved together. */
  groupId: string;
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

/** Fields that may be written on the wire. Keep in sync with `canvasOpSchema` in @collabdocs/shared. */
export const CANVAS_FIELDS: readonly CanvasField[] = [
  'kind',
  'x',
  'y',
  'width',
  'height',
  'fill',
  'text',
  'zIndex',
  'deleted',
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

export type CanvasShapeInit = Pick<CanvasShape, 'id' | 'kind' | 'zIndex'> &
  Partial<Omit<CanvasShape, 'id' | 'kind' | 'zIndex' | 'deleted'>>;

export type CanvasShapePatch = Partial<Omit<CanvasShape, 'id' | 'deleted'>>;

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

const STROKE_STYLES: readonly CanvasStrokeStyle[] = ['solid', 'dashed', 'dotted'];
const TEXT_ALIGNS: readonly CanvasTextAlign[] = ['left', 'center', 'right'];
const FONT_FAMILIES: readonly CanvasFontFamily[] = ['sans', 'hand', 'serif', 'mono'];

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function str(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/** Defaults for fields a replica has not seen, so documents written by older clients still render. */
function defaultRadius(kind: CanvasShapeKind): number {
  if (kind === 'rect') return 10;
  if (kind === 'sticky') return 4;
  return 0;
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

  createShape(shape: CanvasShapeInit): CanvasOp[] {
    return this.writeFields(shape.id, { ...shape, deleted: false });
  }

  updateShape(shapeId: string, patch: CanvasShapePatch): CanvasOp[] {
    return this.writeFields(shapeId, patch);
  }

  deleteShape(shapeId: string): CanvasOp[] {
    return this.writeFields(shapeId, { deleted: true });
  }

  /** Reverses `deleteShape` (used by undo); a later timestamp wins over the delete. */
  restoreShape(shapeId: string): CanvasOp[] {
    return this.writeFields(shapeId, { deleted: false });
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
    const grouped = new Map<string, Partial<Record<CanvasField | 'id', unknown>>>();
    for (const [key, reg] of this.registers.entries()) {
      const parsed = parseRegisterKey(key);
      if (!parsed) continue;
      let shape = grouped.get(parsed.shapeId);
      if (!shape) {
        shape = { id: parsed.shapeId };
        grouped.set(parsed.shapeId, shape);
      }
      shape[parsed.field] = reg.value;
    }

    const active: CanvasShape[] = [];
    for (const s of grouped.values()) {
      if (s.deleted === true) continue;
      if (typeof s.kind !== 'string') continue;
      const kind = s.kind as CanvasShapeKind;
      active.push({
        id: s.id as string,
        kind,
        x: num(s.x, 100),
        y: num(s.y, 100),
        width: num(s.width, 160),
        height: num(s.height, 100),
        fill: str(s.fill, '#fef08a'),
        text: str(s.text, ''),
        zIndex: str(s.zIndex, 'V'),
        deleted: false,
        stroke: str(s.stroke, 'auto'),
        strokeWidth: num(s.strokeWidth, 2),
        strokeStyle: oneOf(s.strokeStyle, STROKE_STYLES, 'solid'),
        opacity: Math.min(100, Math.max(0, num(s.opacity, 100))),
        rotation: num(s.rotation, 0),
        radius: Math.max(0, num(s.radius, defaultRadius(kind))),
        fontSize: Math.max(6, num(s.fontSize, kind === 'text' ? 20 : 16)),
        fontFamily: oneOf(s.fontFamily, FONT_FAMILIES, 'sans'),
        textAlign: oneOf(s.textAlign, TEXT_ALIGNS, 'center'),
        color: str(s.color, 'auto'),
        points: str(s.points, ''),
        src: str(s.src, ''),
        locked: s.locked === true,
        name: str(s.name, ''),
        startBinding: str(s.startBinding, ''),
        endBinding: str(s.endBinding, ''),
        startHead: str(s.startHead, ''),
        endHead: str(s.endHead, ''),
        groupId: str(s.groupId, ''),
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
