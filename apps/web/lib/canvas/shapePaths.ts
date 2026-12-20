export type ShapeVariant =
  | 'triangle'
  | 'star'
  | 'hexagon'
  | 'pentagon'
  | 'octagon'
  | 'heart'
  | 'cloud'
  | 'cross'
  | 'chevron'
  | 'parallelogram'
  | 'trapezoid'
  | 'cylinder'
  | 'callout'
  | 'document'
  | 'blockArrow';

export const SHAPE_VARIANTS: readonly ShapeVariant[] = [
  'triangle',
  'star',
  'hexagon',
  'pentagon',
  'octagon',
  'heart',
  'cloud',
  'cross',
  'chevron',
  'parallelogram',
  'trapezoid',
  'cylinder',
  'callout',
  'document',
  'blockArrow',
];

export function isShapeVariant(v: string): v is ShapeVariant {
  return (SHAPE_VARIANTS as readonly string[]).includes(v);
}

type Seg = [cmd: 'M' | 'L' | 'C' | 'Q' | 'Z', ...nums: number[]];

const poly = (pts: Array<[number, number]>): Seg[] => [
  ['M', ...pts[0]!],
  ...pts.slice(1).map((p): Seg => ['L', ...p]),
  ['Z'],
];

function star(): Seg[] {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 10; i += 1) {
    const r = i % 2 === 0 ? 0.5 : 0.21;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push([0.5 + Math.cos(a) * r, 0.53 + Math.sin(a) * r * 1.0]);
  }
  return poly(pts);
}

const PATHS: Record<ShapeVariant, Seg[]> = {
  triangle: poly([
    [0.5, 0],
    [1, 1],
    [0, 1],
  ]),
  star: star(),
  hexagon: poly([
    [0.25, 0],
    [0.75, 0],
    [1, 0.5],
    [0.75, 1],
    [0.25, 1],
    [0, 0.5],
  ]),
  pentagon: poly([
    [0.5, 0],
    [1, 0.38],
    [0.81, 1],
    [0.19, 1],
    [0, 0.38],
  ]),
  octagon: poly([
    [0.3, 0],
    [0.7, 0],
    [1, 0.3],
    [1, 0.7],
    [0.7, 1],
    [0.3, 1],
    [0, 0.7],
    [0, 0.3],
  ]),
  heart: [
    ['M', 0.5, 0.95],
    ['C', 0.1, 0.62, 0, 0.38, 0.15, 0.2],
    ['C', 0.28, 0.05, 0.46, 0.08, 0.5, 0.25],
    ['C', 0.54, 0.08, 0.72, 0.05, 0.85, 0.2],
    ['C', 1, 0.38, 0.9, 0.62, 0.5, 0.95],
    ['Z'],
  ],
  cloud: [
    ['M', 0.25, 0.88],
    ['C', 0.08, 0.88, 0, 0.72, 0.07, 0.58],
    ['C', 0.0, 0.42, 0.12, 0.3, 0.27, 0.34],
    ['C', 0.3, 0.14, 0.52, 0.04, 0.66, 0.18],
    ['C', 0.74, 0.08, 0.94, 0.12, 0.94, 0.34],
    ['C', 1, 0.4, 1, 0.62, 0.92, 0.7],
    ['C', 0.94, 0.82, 0.86, 0.9, 0.75, 0.88],
    ['Z'],
  ],
  cross: poly([
    [0.35, 0],
    [0.65, 0],
    [0.65, 0.35],
    [1, 0.35],
    [1, 0.65],
    [0.65, 0.65],
    [0.65, 1],
    [0.35, 1],
    [0.35, 0.65],
    [0, 0.65],
    [0, 0.35],
    [0.35, 0.35],
  ]),
  chevron: poly([
    [0, 0],
    [0.65, 0],
    [1, 0.5],
    [0.65, 1],
    [0, 1],
    [0.35, 0.5],
  ]),
  parallelogram: poly([
    [0.2, 0],
    [1, 0],
    [0.8, 1],
    [0, 1],
  ]),
  trapezoid: poly([
    [0.2, 0],
    [0.8, 0],
    [1, 1],
    [0, 1],
  ]),
  cylinder: [
    ['M', 0, 0.15],
    ['C', 0, -0.05, 1, -0.05, 1, 0.15],
    ['L', 1, 0.85],
    ['C', 1, 1.05, 0, 1.05, 0, 0.85],
    ['Z'],
  ],
  callout: [
    ['M', 0.08, 0],
    ['L', 0.92, 0],
    ['Q', 1, 0, 1, 0.12],
    ['L', 1, 0.62],
    ['Q', 1, 0.74, 0.92, 0.74],
    ['L', 0.4, 0.74],
    ['L', 0.2, 1],
    ['L', 0.24, 0.74],
    ['L', 0.08, 0.74],
    ['Q', 0, 0.74, 0, 0.62],
    ['L', 0, 0.12],
    ['Q', 0, 0, 0.08, 0],
    ['Z'],
  ],
  document: [
    ['M', 0, 0],
    ['L', 1, 0],
    ['L', 1, 0.86],
    ['C', 0.83, 0.72, 0.67, 1, 0.5, 0.88],
    ['C', 0.33, 0.76, 0.17, 1, 0, 0.86],
    ['Z'],
  ],
  blockArrow: poly([
    [0, 0.3],
    [0.6, 0.3],
    [0.6, 0],
    [1, 0.5],
    [0.6, 1],
    [0.6, 0.7],
    [0, 0.7],
  ]),
};

const round = (n: number) => Math.round(n * 100) / 100;

/** Path data scaled to the shape's box. Origin is the top-left of the box. */
export function variantPath(
  variant: ShapeVariant,
  w: number,
  h: number,
): { d: string; extra?: string } {
  const segs = PATHS[variant];
  const d = segs
    .map(([cmd, ...nums]) => {
      if (cmd === 'Z') return 'Z';
      const scaled = nums.map((n, i) => round(n * (i % 2 === 0 ? w : h)));
      return `${cmd} ${scaled.join(' ')}`;
    })
    .join(' ');
  if (variant === 'cylinder') {
    return {
      d,
      extra: `M 0 ${round(h * 0.15)} C 0 ${round(h * 0.35)} ${w} ${round(h * 0.35)} ${w} ${round(h * 0.15)}`,
    };
  }
  return { d };
}
