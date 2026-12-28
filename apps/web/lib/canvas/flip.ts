/** Mirroring a selection, and the style fields that can be copied between elements. */
import type { CanvasShape, CanvasShapePatch } from '@collabdocs/crdt';
import { bindingTarget } from './connectors';
import { boxBounds, parsePoints, stringifyPoints, unionRects } from './geometry';

export type FlipAxis = 'x' | 'y';

function mirrorBinding(binding: string, axis: FlipAxis): string {
  const [id, anchor = 'auto'] = binding.split('|');
  const sides: Record<string, string> =
    axis === 'x' ? { left: 'right', right: 'left' } : { top: 'bottom', bottom: 'top' };
  if (anchor.startsWith('@')) {
    const [u, v] = anchor.slice(1).split(',').map(Number);
    return `${id}|@${axis === 'x' ? 1 - u! : u},${axis === 'y' ? 1 - v! : v}`;
  }
  return `${id}|${sides[anchor] ?? anchor}`;
}

/** Patches that mirror `selected` about the middle of its combined bounds. */
export function flipPatches(
  selected: readonly CanvasShape[],
  axis: FlipAxis,
): Array<{ id: string; patch: CanvasShapePatch }> {
  const bounds = unionRects(selected.map((s) => boxBounds(s)));
  if (!bounds) return [];
  const flipped = new Set(selected.map((s) => s.id));
  return selected.map((s) => {
    const patch: CanvasShapePatch =
      axis === 'x'
        ? { x: 2 * bounds.x + bounds.width - s.x - s.width }
        : { y: 2 * bounds.y + bounds.height - s.y - s.height };
    if (s.rotation) patch.rotation = -s.rotation;
    if (s.points) {
      patch.points = stringifyPoints(
        parsePoints(s.points).map((p) =>
          axis === 'x' ? { x: 1 - p.x, y: p.y } : { x: p.x, y: 1 - p.y },
        ),
      );
    }
    // An arrow stays connected only to elements that are mirrored along with it.
    for (const end of ['startBinding', 'endBinding'] as const) {
      if (!s[end]) continue;
      patch[end] = flipped.has(bindingTarget(s[end])) ? mirrorBinding(s[end], axis) : '';
    }
    return { id: s.id, patch };
  });
}

const STYLE_FIELDS = [
  'fill',
  'stroke',
  'strokeWidth',
  'strokeStyle',
  'opacity',
  'radius',
  'fontSize',
  'fontFamily',
  'textAlign',
  'color',
  'startHead',
  'endHead',
] as const;

export const styleOf = (s: CanvasShape): CanvasShapePatch =>
  Object.fromEntries(STYLE_FIELDS.map((field) => [field, s[field]]));
