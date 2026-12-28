import type {
  CanvasFontFamily,
  CanvasShape,
  CanvasStrokeStyle,
  CanvasTextAlign,
} from '@collabdocs/crdt';

/** Style attributes remembered between shapes ("current item style", like Excalidraw). */
export interface DrawStyle {
  fill: string;
  stroke: string;
  strokeWidth: number;
  strokeStyle: CanvasStrokeStyle;
  opacity: number;
  fontFamily: CanvasFontFamily;
  fontSize: number;
  textAlign: CanvasTextAlign;
  color: string;
  radius: number;
}

export const DEFAULT_STYLE: DrawStyle = {
  fill: 'transparent',
  stroke: 'auto',
  strokeWidth: 2,
  strokeStyle: 'solid',
  opacity: 100,
  fontFamily: 'sans',
  fontSize: 16,
  textAlign: 'center',
  color: 'auto',
  radius: 10,
};

export const INK_LIGHT = '#1f1f2e';
export const INK_DARK = '#ecebf5';

export const FILL_SWATCHES = [
  'transparent',
  '#ffffff',
  '#f3f4f6',
  '#d1d5db',
  '#1f2937',
  '#e0e7ff',
  '#ddd6fe',
  '#dbeafe',
  '#bfdbfe',
  '#d1fae5',
  '#a7f3d0',
  '#fef9c3',
  '#fef08a',
  '#ffedd5',
  '#fed7aa',
  '#fee2e2',
  '#fecaca',
  '#fce7f3',
  '#fbcfe8',
  '#2f4de0',
  '#2563eb',
  '#059669',
  '#d97706',
  '#dc2626',
] as const;

export const STROKE_SWATCHES = [
  'auto',
  '#6b7280',
  '#2f4de0',
  '#2563eb',
  '#0891b2',
  '#059669',
  '#d97706',
  '#dc2626',
  '#db2777',
  '#ffffff',
] as const;

export const STROKE_WIDTHS = [
  { value: 1, label: 'Thin' },
  { value: 2, label: 'Regular' },
  { value: 4, label: 'Bold' },
  { value: 7, label: 'Heavy' },
] as const;

export const FONT_STACKS: Record<CanvasFontFamily, string> = {
  sans: "'Plus Jakarta Sans Variable', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
  hand: "Kalam, 'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive",
  serif: "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, 'Times New Roman', serif",
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
};

export const FONT_LABELS: Record<CanvasFontFamily, string> = {
  sans: 'Sans',
  hand: 'Hand',
  serif: 'Serif',
  mono: 'Mono',
};

const COLOR_RE =
  /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.\s,%/]+\)|hsla?\(\s*[\d.\s,%/deg]+\)|transparent|auto)$/i;

/**
 * Colours arrive from remote peers, so only accept plain colour syntax. This keeps `url(...)`
 * references and other CSS from ever reaching an SVG attribute.
 */
export function safeColor(value: string, fallback: string): string {
  const v = value.trim();
  return COLOR_RE.test(v) ? v : fallback;
}

export function parseHex(color: string): [number, number, number] | null {
  let c = color.trim().toLowerCase();
  if (!c.startsWith('#')) return null;
  c = c.slice(1);
  if (c.length === 3 || c.length === 4) {
    c = c
      .split('')
      .map((ch) => ch + ch)
      .join('');
  }
  if (c.length !== 6 && c.length !== 8) return null;
  const n = Number.parseInt(c.slice(0, 6), 16);
  if (Number.isNaN(n)) return null;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function luminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export interface ResolvedColors {
  stroke: string;
  fill: string;
  text: string;
}

/** Turns stored `auto` / `transparent` tokens into concrete colours for the current theme. */
export function resolveColors(
  shape: Pick<CanvasShape, 'stroke' | 'fill' | 'color' | 'kind'>,
  dark: boolean,
  monochrome = false,
): ResolvedColors {
  if (monochrome) {
    const ink = dark ? '#ffffff' : '#000000';
    const paper = dark ? '#121212' : '#ffffff';
    const rawFill = safeColor(shape.fill, 'transparent');
    const rgb = parseHex(rawFill);
    const isDarkFill = rgb !== null && luminance(rgb) < 0.35;
    const fill = rawFill === 'transparent' ? 'transparent' : isDarkFill ? ink : paper;
    const text = fill === ink ? paper : ink;
    return { stroke: ink, fill, text };
  }
  const ink = dark ? INK_DARK : INK_LIGHT;
  const stroke = shape.stroke === 'auto' ? ink : safeColor(shape.stroke, ink);
  const fill = safeColor(shape.fill, 'transparent');
  let text: string;
  if (shape.color !== 'auto') {
    text = safeColor(shape.color, ink);
  } else if (fill === 'transparent') {
    text = shape.kind === 'sticky' ? INK_LIGHT : ink;
  } else {
    const rgb = parseHex(fill);
    text = rgb && luminance(rgb) < 0.35 ? '#ffffff' : INK_LIGHT;
  }
  return { stroke, fill, text };
}

export function dashArray(style: CanvasStrokeStyle, width: number): string | undefined {
  if (style === 'dashed') return `${width * 4} ${width * 3}`;
  if (style === 'dotted') return `${Math.max(0.1, width * 0.01)} ${width * 2.2}`;
  return undefined;
}

export interface ColorPair {
  fill: string;
  stroke: string;
}

/** Curated harmonious fill/stroke pairs for JojoPen-style random color drawing. */
export const RANDOM_COLOR_PAIRS: readonly ColorPair[] = [
  { fill: '#e0e7ff', stroke: '#2f4de0' },
  { fill: '#dbeafe', stroke: '#2563eb' },
  { fill: '#d1fae5', stroke: '#059669' },
  { fill: '#fef9c3', stroke: '#d97706' },
  { fill: '#ffedd5', stroke: '#ea580c' },
  { fill: '#fee2e2', stroke: '#dc2626' },
  { fill: '#fce7f3', stroke: '#db2777' },
  { fill: '#cffafe', stroke: '#0891b2' },
];

export function pickRandomStyleColors(excludeFill?: string): ColorPair {
  const candidates = excludeFill
    ? RANDOM_COLOR_PAIRS.filter((pair) => pair.fill !== excludeFill)
    : RANDOM_COLOR_PAIRS;
  const pool = candidates.length > 0 ? candidates : RANDOM_COLOR_PAIRS;
  return pool[Math.floor(Math.random() * pool.length)] ?? RANDOM_COLOR_PAIRS[0]!;
}

/** A complete shape with defaults, for drafts and previews that never touch the CRDT. */
export function blankShape(o: Partial<CanvasShape> & Pick<CanvasShape, 'kind'>): CanvasShape {
  return {
    id: 'draft',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    fill: 'transparent',
    text: '',
    zIndex: 'V',
    deleted: false,
    stroke: 'auto',
    strokeWidth: 2,
    strokeStyle: 'solid',
    opacity: 100,
    rotation: 0,
    radius: 0,
    fontSize: 16,
    fontFamily: 'sans',
    textAlign: 'center',
    color: 'auto',
    points: '',
    src: '',
    locked: false,
    name: '',
    startBinding: '',
    endBinding: '',
    startHead: '',
    endHead: '',
    groupId: '',
    ...o,
  };
}
