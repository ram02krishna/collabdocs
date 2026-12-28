/** Hand-drawn rendering of shapes and lines, as real rough geometry rather than a filter. */
import type { CanvasShape } from '@collabdocs/crdt';
import rough from 'roughjs';
import type { Vec } from '@/lib/canvas/geometry';
import { outline } from '@/lib/canvas/outline';
import { isShapeVariant, variantPath } from '@/lib/canvas/shapePaths';

const generator = rough.generator();

export const SKETCHABLE = new Set<CanvasShape['kind']>([
  'rect',
  'ellipse',
  'diamond',
  'shape',
  'line',
  'arrow',
]);

/** A stable number per element, so its strokes don't jitter between renders or between users. */
function seedFrom(id: string): number {
  let hash = 0;
  for (const ch of id) hash = (Math.imul(hash, 31) + ch.charCodeAt(0)) | 0;
  return (hash >>> 1) + 1;
}

export function SketchBody({
  shape,
  path,
  fill,
  stroke,
  dash,
  mask,
}: {
  shape: CanvasShape;
  /** The drawn path, for lines and arrows. */
  path?: Vec[];
  fill: string;
  stroke: string;
  dash?: string;
  mask?: string;
}) {
  const { width: w, height: h, kind, strokeWidth } = shape;
  const filled = fill !== 'transparent' && fill !== 'none';
  const options = {
    seed: seedFrom(shape.id),
    roughness: 1.2,
    stroke: strokeWidth > 0 ? stroke : 'none',
    strokeWidth,
    fill: filled ? fill : undefined,
    fillStyle: 'hachure',
    fillWeight: Math.max(1, strokeWidth / 2),
    hachureGap: Math.max(6, strokeWidth * 4),
    strokeLineDash: dash?.split(/[ ,]+/).map(Number),
    // Keeps corners and arrow tips where the clean version has them.
    preserveVertices: true,
  };

  let drawables;
  if (path) {
    const pts = path.map((p): [number, number] => [p.x, p.y]);
    drawables = [generator.linearPath(pts, options)];
  } else if (kind === 'ellipse') {
    drawables = [generator.ellipse(w / 2, h / 2, w, h, options)];
  } else if (kind === 'shape' && isShapeVariant(shape.src)) {
    const { d, extra } = variantPath(shape.src, w, h);
    drawables = [generator.path(d, options)];
    if (extra) drawables.push(generator.path(extra, { ...options, fill: undefined }));
  } else {
    const d = outline(shape)
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
      .join(' ');
    drawables = [generator.path(`${d} Z`, options)];
  }

  return (
    <g mask={mask} strokeLinecap="round" strokeLinejoin="round">
      {drawables
        .flatMap((drawable) => generator.toPaths(drawable))
        .map((p, i) => (
          <path
            key={i}
            d={p.d}
            stroke={p.stroke}
            strokeWidth={p.strokeWidth}
            fill={p.fill ?? 'none'}
            strokeDasharray={p.stroke === options.stroke ? dash : undefined}
          />
        ))}
    </g>
  );
}
