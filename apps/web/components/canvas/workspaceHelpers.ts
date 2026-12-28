import type { CanvasShape, CanvasShapeKind } from '@collabdocs/crdt';
import type { ShapeSpec } from '@/lib/collab/canvasClient';
import { boxBounds, rectFromPoints, type Rect, type Vec } from '@/lib/canvas/geometry';
import { pickFields } from '@/lib/canvas/history';
import type { DrawStyle } from '@/lib/canvas/style';
import { measureTextHeight, measureTextWidth, TEXT_PADDING } from '@/lib/canvas/textMetrics';

export const DEFAULT_SIZE: Record<string, { w: number; h: number }> = {
  rect: { w: 160, h: 100 },
  ellipse: { w: 150, h: 100 },
  diamond: { w: 150, h: 110 },
  sticky: { w: 170, h: 140 },
  text: { w: 200, h: 40 },
};

export const STICKY_FILL = '#fef08a';

/** A spec that reproduces `shape` (without identity or stacking, which the client assigns). */
export function specFromShape(shape: CanvasShape): ShapeSpec {
  const { zIndex: _z, ...rest } = pickFields(shape);
  void _z;
  // `sourceId` lets copied arrows re-point at the copied elements.
  return { ...rest, sourceId: shape.id };
}

/** Spec for a new shape drawn with the current style. */
export function specFor(
  kind: CanvasShapeKind,
  box: Rect,
  style: DrawStyle,
  extra: Partial<ShapeSpec> = {},
): ShapeSpec {
  const base: ShapeSpec = {
    kind,
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.max(1, Math.round(box.width)),
    height: Math.max(1, Math.round(box.height)),
    fill: style.fill,
    stroke: style.stroke,
    strokeWidth: style.strokeWidth,
    strokeStyle: style.strokeStyle,
    opacity: style.opacity,
    rotation: 0,
    radius: kind === 'rect' ? style.radius : 0,
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    textAlign: style.textAlign,
    color: style.color,
    text: '',
  };
  if (kind === 'sticky') {
    Object.assign(base, {
      fill: STICKY_FILL,
      strokeWidth: 0,
      radius: 4,
      fontFamily: 'hand',
      fontSize: 18,
      textAlign: 'left',
      color: 'auto',
    });
  } else if (kind === 'text') {
    Object.assign(base, {
      fill: 'transparent',
      strokeWidth: 0,
      textAlign: 'left',
      fontSize: Math.max(20, style.fontSize),
    });
  } else if (kind === 'arrow') {
    Object.assign(base, { fill: 'transparent' });
  }
  return { ...base, ...extra };
}

/** Rect for a drag-to-create gesture. Shift makes it square, Alt grows from the start point. */
export function dragBox(start: Vec, end: Vec, square: boolean, fromCenter: boolean): Rect {
  let dx = end.x - start.x;
  let dy = end.y - start.y;
  if (square) {
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * m;
    dy = Math.sign(dy || 1) * m;
  }
  if (fromCenter) {
    return {
      x: start.x - Math.abs(dx),
      y: start.y - Math.abs(dy),
      width: Math.abs(dx) * 2,
      height: Math.abs(dy) * 2,
    };
  }
  return rectFromPoints(start, { x: start.x + dx, y: start.y + dy });
}

export function fitTextHeight(
  shape: Pick<CanvasShape, 'width' | 'fontSize' | 'fontFamily'>,
  text: string,
): number {
  return (
    measureTextHeight(text, shape.width - TEXT_PADDING * 2, shape.fontSize, shape.fontFamily) +
    TEXT_PADDING * 2
  );
}

/**
 * The box a text shape needs for `text`. Auto-width text (`src: 'auto'`) grows sideways with
 * what is typed, anchored by its alignment; wrapped text keeps its width and grows downwards.
 */
export function textBox(shape: CanvasShape, text: string): Rect {
  if (shape.src !== 'auto')
    return { x: shape.x, y: shape.y, width: shape.width, height: fitTextHeight(shape, text) };
  const width = measureTextWidth(text, shape.fontSize, shape.fontFamily) + TEXT_PADDING * 2 + 2;
  const height = fitTextHeight({ ...shape, width: width + 4 }, text);
  const align = shape.textAlign === 'left' ? 0.5 : shape.textAlign === 'right' ? -0.5 : 0;
  const dx = (width - shape.width) * align;
  const dy = (height - shape.height) / 2;
  const angle = (shape.rotation * Math.PI) / 180;
  const cx = shape.x + shape.width / 2 + dx * Math.cos(angle) - dy * Math.sin(angle);
  const cy = shape.y + shape.height / 2 + dx * Math.sin(angle) + dy * Math.cos(angle);
  return { x: cx - width / 2, y: cy - height / 2, width, height };
}

export function boundsOf(shapes: CanvasShape[]): Rect | null {
  if (shapes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of shapes) {
    const b = boxBounds(s);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function normalizeAngle(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return a;
}

export function pickGridStep(zoom: number, base: number): number {
  let step = base;
  while (step * zoom < 14) step *= 2;
  while (step * zoom > 48 && step > 5) step /= 2;
  return step;
}

export function readImageSize(url: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth || 320, h: img.naturalHeight || 240 });
    img.onerror = () => reject(new Error('That file could not be read as an image'));
    img.src = url;
  });
}
