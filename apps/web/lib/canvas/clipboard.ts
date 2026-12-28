import { CANVAS_FIELDS, type CanvasShape, type CanvasShapeKind } from '@collabdocs/crdt';
import type { ShapeSpec } from '@/lib/collab/canvasClient';
import { pickFields } from './history';

export const CLIPBOARD_MARKER = 'collabdocs-canvas:v1:';

const KINDS: readonly CanvasShapeKind[] = [
  'rect',
  'ellipse',
  'sticky',
  'text',
  'diamond',
  'line',
  'arrow',
  'draw',
  'shape',
  'icon',
  'image',
  'frame',
  'embed',
];

const NUMERIC = new Set([
  'x',
  'y',
  'width',
  'height',
  'strokeWidth',
  'opacity',
  'rotation',
  'radius',
  'fontSize',
]);
const STRINGS = new Set([
  'fill',
  'text',
  'stroke',
  'strokeStyle',
  'fontFamily',
  'textAlign',
  'color',
  'points',
  'src',
  'name',
  'startBinding',
  'endBinding',
  'startHead',
  'endHead',
  'groupId',
]);

const MAX_ITEMS = 500;
const MAX_STRING = 20_000;

export function serializeShapes(shapes: CanvasShape[]): string {
  return CLIPBOARD_MARKER + JSON.stringify(shapes.map((s) => ({ ...pickFields(s), id: s.id })));
}

/** Validates clipboard JSON from another tab or user. Unknown keys and bad types are dropped. */
export function parseClipboard(raw: string): ShapeSpec[] | null {
  if (!raw.startsWith(CLIPBOARD_MARKER)) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw.slice(CLIPBOARD_MARKER.length));
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;
  const out: ShapeSpec[] = [];
  for (const item of data.slice(0, MAX_ITEMS)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.kind !== 'string' || !(KINDS as readonly string[]).includes(rec.kind)) continue;
    const spec: Record<string, unknown> = { kind: rec.kind };
    for (const field of CANVAS_FIELDS) {
      if (field === 'kind' || field === 'zIndex' || field === 'deleted') continue;
      const v = rec[field];
      if (NUMERIC.has(field) && typeof v === 'number' && Number.isFinite(v)) spec[field] = v;
      else if (STRINGS.has(field) && typeof v === 'string' && v.length <= MAX_STRING)
        spec[field] = v;
      else if (field === 'locked' && typeof v === 'boolean') spec[field] = v;
    }
    if (typeof spec.x !== 'number' || typeof spec.y !== 'number') continue;
    if (typeof spec.width !== 'number' || typeof spec.height !== 'number') continue;
    if (typeof rec.id === 'string') spec.sourceId = rec.id;
    out.push(spec as unknown as ShapeSpec);
  }
  return out.length > 0 ? out : null;
}
