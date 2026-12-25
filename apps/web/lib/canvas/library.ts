import type { CanvasShapeKind } from '@collabdocs/crdt';
import type { ShapeSpec } from '@/lib/collab/canvasClient';
import { boxFromWorldPoints, unionRects, type Vec } from './geometry';
import { ICON_NAMES } from './icons';
import type { ShapeVariant } from './shapePaths';
import { DEFAULT_STYLE } from './style';
import { LINE_HEIGHT, TEXT_PADDING } from './textMetrics';

/** Specs are laid out around (0, 0); `placeSpecs` moves the group to where it is dropped. */
export type LibrarySpec = ShapeSpec & Required<Pick<ShapeSpec, 'x' | 'y' | 'width' | 'height'>>;

export function placeSpecs(specs: LibrarySpec[], center: Vec): LibrarySpec[] {
  const bounds = unionRects(
    specs.map((s) => ({ x: s.x, y: s.y, width: s.width, height: s.height })),
  );
  if (!bounds) return [];
  const dx = center.x - (bounds.x + bounds.width / 2);
  const dy = center.y - (bounds.y + bounds.height / 2);
  return specs.map((s) => ({ ...s, x: Math.round(s.x + dx), y: Math.round(s.y + dy) }));
}

/* ------------------------------------------------------------------------------------------ */
/* Spec builders                                                                               */
/* ------------------------------------------------------------------------------------------ */

type Opts = Partial<Omit<ShapeSpec, 'kind' | 'x' | 'y' | 'width' | 'height'>>;

const shape = (
  kind: CanvasShapeKind,
  x: number,
  y: number,
  width: number,
  height: number,
  opts: Opts = {},
): LibrarySpec => ({
  kind,
  x,
  y,
  width,
  height,
  fill: DEFAULT_STYLE.fill,
  stroke: DEFAULT_STYLE.stroke,
  strokeWidth: DEFAULT_STYLE.strokeWidth,
  strokeStyle: 'solid',
  opacity: 100,
  rotation: 0,
  fontSize: 16,
  fontFamily: 'sans',
  textAlign: 'center',
  color: 'auto',
  text: '',
  ...opts,
});

export const rect = (x: number, y: number, w: number, h: number, text = '', o: Opts = {}) =>
  shape('rect', x, y, w, h, { radius: 10, text, ...o });
export const ellipse = (x: number, y: number, w: number, h: number, text = '', o: Opts = {}) =>
  shape('ellipse', x, y, w, h, { text, ...o });
export const diamond = (x: number, y: number, w: number, h: number, text = '', o: Opts = {}) =>
  shape('diamond', x, y, w, h, { text, ...o });
const sticky = (x: number, y: number, text: string, fill = '#fef08a', o: Opts = {}) =>
  shape('sticky', x, y, 170, 140, {
    fill,
    text,
    radius: 4,
    fontFamily: 'hand',
    fontSize: 18,
    textAlign: 'left',
    ...o,
  });
/** Height a text box needs so no line is cut off. The line wrapping is estimated. */
export function textHeight(value: string, width: number, fontSize: number): number {
  const perLine = Math.max(1, Math.floor((width - TEXT_PADDING * 2) / (fontSize * 0.55)));
  const lines = value
    .split('\n')
    .reduce((total, line) => total + Math.max(1, Math.ceil(line.length / perLine)), 0);
  return Math.ceil(lines * fontSize * LINE_HEIGHT + TEXT_PADDING * 2);
}

/** `h` is the smallest height wanted; the box grows when the text needs more. */
export const text = (x: number, y: number, w: number, h: number, value: string, o: Opts = {}) =>
  shape('text', x, y, w, Math.max(h, textHeight(value, w, o.fontSize ?? 20)), {
    fill: 'transparent',
    text: value,
    textAlign: 'left',
    fontSize: 20,
    ...o,
  });
const variant = (v: ShapeVariant, x: number, y: number, w: number, h: number, o: Opts = {}) =>
  shape('shape', x, y, w, h, { src: v, ...o });

/** Straight segments through the given world points. */
export function polyline(kind: 'line' | 'arrow', pts: Vec[], o: Opts = {}): LibrarySpec {
  const box = boxFromWorldPoints(pts);
  return shape(kind, box.x, box.y, box.width, box.height, {
    fill: 'transparent',
    points: box.points,
    ...o,
  });
}
const arrow = (x1: number, y1: number, x2: number, y2: number, o: Opts = {}) =>
  polyline(
    'arrow',
    [
      { x: x1, y: y1 },
      { x: x2, y: y2 },
    ],
    o,
  );
const line = (x1: number, y1: number, x2: number, y2: number, o: Opts = {}) =>
  polyline(
    'line',
    [
      { x: x1, y: y1 },
      { x: x2, y: y2 },
    ],
    o,
  );

/* ------------------------------------------------------------------------------------------ */
/* Assets                                                                                      */
/* ------------------------------------------------------------------------------------------ */

export type AssetCategory = 'shapes' | 'flow' | 'arrows' | 'text' | 'stickies' | 'icons';

export interface AssetDef {
  id: string;
  label: string;
  category: AssetCategory;
  make: () => LibrarySpec[];
}

export const ASSET_CATEGORIES: Array<{ id: AssetCategory; label: string }> = [
  { id: 'shapes', label: 'Shapes' },
  { id: 'flow', label: 'Flowchart' },
  { id: 'arrows', label: 'Arrows' },
  { id: 'text', label: 'Text' },
  { id: 'stickies', label: 'Notes' },
  { id: 'icons', label: 'Icons' },
];

const STICKY_COLORS: Array<[string, string]> = [
  ['Yellow', '#fef08a'],
  ['Pink', '#fbcfe8'],
  ['Blue', '#bfdbfe'],
  ['Green', '#a7f3d0'],
  ['Orange', '#fed7aa'],
  ['Violet', '#ddd6fe'],
];

const VARIANT_ASSETS: Array<[ShapeVariant, string]> = [
  ['triangle', 'Triangle'],
  ['star', 'Star'],
  ['hexagon', 'Hexagon'],
  ['pentagon', 'Pentagon'],
  ['octagon', 'Octagon'],
  ['heart', 'Heart'],
  ['cloud', 'Cloud'],
  ['cross', 'Plus'],
  ['chevron', 'Chevron'],
  ['blockArrow', 'Block arrow'],
  ['callout', 'Callout'],
];

export const ASSETS: AssetDef[] = [
  { id: 'rect', label: 'Rectangle', category: 'shapes', make: () => [rect(0, 0, 160, 100)] },
  {
    id: 'square',
    label: 'Square',
    category: 'shapes',
    make: () => [rect(0, 0, 120, 120)],
  },
  {
    id: 'rounded',
    label: 'Rounded',
    category: 'shapes',
    make: () => [rect(0, 0, 160, 100, '', { radius: 36 })],
  },
  { id: 'ellipse', label: 'Ellipse', category: 'shapes', make: () => [ellipse(0, 0, 150, 100)] },
  { id: 'circle', label: 'Circle', category: 'shapes', make: () => [ellipse(0, 0, 120, 120)] },
  { id: 'diamond', label: 'Diamond', category: 'shapes', make: () => [diamond(0, 0, 140, 110)] },
  ...VARIANT_ASSETS.map(([v, label]): AssetDef => ({
    id: `v-${v}`,
    label,
    category: 'shapes',
    make: () => [variant(v, 0, 0, v === 'callout' || v === 'blockArrow' ? 160 : 120, 120)],
  })),

  {
    id: 'flow-terminator',
    label: 'Start / end',
    category: 'flow',
    make: () => [rect(0, 0, 160, 60, 'Start', { radius: 999 })],
  },
  {
    id: 'flow-process',
    label: 'Process',
    category: 'flow',
    make: () => [rect(0, 0, 160, 80, 'Process', { radius: 6 })],
  },
  {
    id: 'flow-decision',
    label: 'Decision',
    category: 'flow',
    make: () => [diamond(0, 0, 160, 110, 'Yes / no?')],
  },
  {
    id: 'flow-data',
    label: 'Input / output',
    category: 'flow',
    make: () => [variant('parallelogram', 0, 0, 160, 80, { text: 'Data' })],
  },
  {
    id: 'flow-doc',
    label: 'Document',
    category: 'flow',
    make: () => [variant('document', 0, 0, 150, 100, { text: 'Document' })],
  },
  {
    id: 'flow-db',
    label: 'Database',
    category: 'flow',
    make: () => [variant('cylinder', 0, 0, 110, 120, { text: 'DB' })],
  },
  {
    id: 'flow-manual',
    label: 'Manual step',
    category: 'flow',
    make: () => [variant('trapezoid', 0, 0, 160, 80, { text: 'Manual' })],
  },
  {
    id: 'flow-connector',
    label: 'Connector',
    category: 'flow',
    make: () => [ellipse(0, 0, 48, 48, 'A')],
  },

  { id: 'arrow', label: 'Arrow', category: 'arrows', make: () => [arrow(0, 0, 180, 0)] },
  { id: 'line', label: 'Line', category: 'arrows', make: () => [line(0, 0, 180, 0)] },
  {
    id: 'arrow-dashed',
    label: 'Dashed arrow',
    category: 'arrows',
    make: () => [arrow(0, 0, 180, 0, { strokeStyle: 'dashed' })],
  },
  {
    id: 'arrow-diag',
    label: 'Diagonal arrow',
    category: 'arrows',
    make: () => [arrow(0, 120, 140, 0)],
  },
  {
    id: 'arrow-elbow',
    label: 'Elbow arrow',
    category: 'arrows',
    make: () => [
      polyline('arrow', [
        { x: 0, y: 0 },
        { x: 120, y: 0 },
        { x: 120, y: 90 },
      ]),
    ],
  },
  {
    id: 'arrow-zigzag',
    label: 'Zig-zag arrow',
    category: 'arrows',
    make: () => [
      polyline('arrow', [
        { x: 0, y: 0 },
        { x: 70, y: 0 },
        { x: 70, y: 70 },
        { x: 140, y: 70 },
      ]),
    ],
  },

  {
    id: 'text-heading',
    label: 'Heading',
    category: 'text',
    make: () => [text(0, 0, 320, 52, 'Add a heading', { fontSize: 40, fontFamily: 'sans' })],
  },
  {
    id: 'text-sub',
    label: 'Subheading',
    category: 'text',
    make: () => [text(0, 0, 280, 36, 'Add a subheading', { fontSize: 26 })],
  },
  {
    id: 'text-body',
    label: 'Body text',
    category: 'text',
    make: () => [text(0, 0, 260, 56, 'Add a little bit of body text', { fontSize: 16 })],
  },
  {
    id: 'text-hand',
    label: 'Handwritten',
    category: 'text',
    make: () => [text(0, 0, 260, 44, 'Scribbled note', { fontSize: 26, fontFamily: 'hand' })],
  },
  {
    id: 'text-mono',
    label: 'Code',
    category: 'text',
    make: () => [text(0, 0, 260, 36, 'const idea = true;', { fontSize: 16, fontFamily: 'mono' })],
  },

  ...STICKY_COLORS.map(([label, fill]): AssetDef => ({
    id: `sticky-${label.toLowerCase()}`,
    label: `${label} note`,
    category: 'stickies',
    make: () => [sticky(0, 0, 'New idea', fill)],
  })),

  ...ICON_NAMES.map((name): AssetDef => ({
    id: `icon-${name}`,
    label: name.replace(/([a-z])([A-Z0-9])/g, '$1 $2'),
    category: 'icons',
    make: () => [
      shape('icon', 0, 0, 72, 72, {
        src: `lucide:${name}`,
        fill: 'transparent',
        strokeWidth: 2,
      }),
    ],
  })),
];

export const ASSET_BY_ID = new Map(ASSETS.map((a) => [a.id, a]));

/* ------------------------------------------------------------------------------------------ */
/* Templates                                                                                   */
/* ------------------------------------------------------------------------------------------ */

export interface TemplateDef {
  id: string;
  label: string;
  description: string;
  make: () => LibrarySpec[];
}

function flowchart(): LibrarySpec[] {
  return [
    rect(0, 0, 160, 56, 'Start', { radius: 999, fill: '#d1fae5' }),
    arrow(80, 56, 80, 100),
    rect(0, 100, 160, 72, 'Collect input', { radius: 6 }),
    arrow(80, 172, 80, 216),
    diamond(-10, 216, 180, 120, 'Valid?', { fill: '#fef3c7' }),
    arrow(170, 276, 260, 276),
    text(190, 250, 50, 24, 'Yes', { fontSize: 14, textAlign: 'center' }),
    rect(260, 240, 160, 72, 'Save result', { radius: 6 }),
    arrow(80, 336, 80, 380),
    text(88, 346, 40, 24, 'No', { fontSize: 14 }),
    rect(0, 380, 160, 72, 'Show error', { radius: 6, fill: '#fee2e2' }),
    arrow(340, 312, 340, 380),
    rect(260, 380, 160, 56, 'Done', { radius: 999, fill: '#d1fae5' }),
  ];
}

function kanban(): LibrarySpec[] {
  const cols: Array<[string, string, string[]]> = [
    ['To do', '#e0e7ff', ['Research competitors', 'Draft outline']],
    ['In progress', '#dbeafe', ['Design review']],
    ['Done', '#d1fae5', ['Kick-off meeting', 'Set up repo']],
  ];
  const out: LibrarySpec[] = [];
  cols.forEach(([title, fill, cards], i) => {
    const x = i * 260;
    out.push(
      rect(x, 0, 240, 420, '', { fill: '#f3f4f6', stroke: '#d1d5db', strokeWidth: 1, radius: 14 }),
    );
    out.push(
      rect(x + 16, 16, 208, 40, title, {
        fill,
        radius: 10,
        strokeWidth: 1,
        fontSize: 15,
        stroke: 'auto',
      }),
    );
    cards.forEach((c, j) =>
      out.push(
        rect(x + 16, 76 + j * 92, 208, 76, c, {
          fill: '#ffffff',
          radius: 10,
          strokeWidth: 1,
          textAlign: 'left',
        }),
      ),
    );
  });
  return out;
}

function mindMap(): LibrarySpec[] {
  const branches: Array<[string, number, number, string]> = [
    ['Goals', -260, -170, '#ddd6fe'],
    ['Audience', 260, -170, '#bfdbfe'],
    ['Channels', -300, 20, '#a7f3d0'],
    ['Budget', 300, 20, '#fed7aa'],
    ['Timeline', -200, 190, '#fbcfe8'],
    ['Metrics', 200, 190, '#fef08a'],
  ];
  const out: LibrarySpec[] = [];
  branches.forEach(([, bx, by]) => {
    const from = { x: 0, y: 0 };
    const to = { x: bx, y: by };
    out.push(line(from.x, from.y, to.x, to.y, { strokeWidth: 2, stroke: '#9ca3af' }));
  });
  branches.forEach(([label, bx, by, fill]) =>
    out.push(rect(bx - 70, by - 28, 140, 56, label, { radius: 999, fill })),
  );
  out.push(
    ellipse(-100, -60, 200, 120, 'Campaign plan', {
      fill: '#2f4de0',
      stroke: '#5b46d6',
      color: '#ffffff',
      fontSize: 20,
    }),
  );
  return out;
}

function swot(): LibrarySpec[] {
  const q: Array<[string, string, number, number]> = [
    ['Strengths', '#d1fae5', 0, 0],
    ['Weaknesses', '#fee2e2', 300, 0],
    ['Opportunities', '#dbeafe', 0, 240],
    ['Threats', '#fef3c7', 300, 240],
  ];
  const out: LibrarySpec[] = [];
  q.forEach(([title, fill, x, y]) => {
    out.push(rect(x, y, 280, 220, '', { fill, radius: 16, strokeWidth: 1 }));
    out.push(text(x + 20, y + 16, 240, 32, title, { fontSize: 22 }));
    out.push(text(x + 20, y + 60, 240, 60, '• Add a point\n• Add another', { fontSize: 16 }));
  });
  return out;
}

function journey(): LibrarySpec[] {
  const steps = ['Discover', 'Sign up', 'Onboard', 'Use', 'Share'];
  const fills = ['#e0e7ff', '#dbeafe', '#d1fae5', '#fef9c3', '#fce7f3'];
  const out: LibrarySpec[] = [];
  steps.forEach((s, i) => {
    const x = i * 200;
    out.push(ellipse(x + 60, 0, 60, 60, String(i + 1), { fill: fills[i]!, fontSize: 20 }));
    out.push(rect(x, 90, 180, 140, '', { fill: '#ffffff', strokeWidth: 1, radius: 14 }));
    out.push(text(x + 16, 102, 148, 28, s, { fontSize: 18 }));
    out.push(text(x + 16, 138, 148, 70, 'What does the user do and feel here?', { fontSize: 14 }));
    if (i < steps.length - 1) out.push(arrow(x + 120, 30, x + 260, 30, { stroke: '#9ca3af' }));
  });
  return out;
}

function retro(): LibrarySpec[] {
  const cols: Array<[string, string, string[]]> = [
    ['Went well', '#a7f3d0', ['Shipped on time', 'Great teamwork']],
    ['To improve', '#fed7aa', ['Too many meetings']],
    ['Action items', '#bfdbfe', ['Write the runbook']],
  ];
  const out: LibrarySpec[] = [];
  cols.forEach(([title, fill, notes], i) => {
    const x = i * 280;
    out.push(text(x, 0, 260, 36, title, { fontSize: 24, textAlign: 'center' }));
    out.push(line(x, 44, x + 260, 44, { stroke: '#9ca3af', strokeWidth: 2 }));
    notes.forEach((n, j) => out.push(sticky(x + 45, 70 + j * 160, n, fill)));
  });
  return out;
}

function wireframe(): LibrarySpec[] {
  return [
    rect(0, 0, 280, 560, '', { fill: '#ffffff', radius: 36, strokeWidth: 3 }),
    rect(20, 52, 240, 44, 'Search…', {
      fill: '#f3f4f6',
      radius: 999,
      strokeWidth: 1,
      textAlign: 'left',
      stroke: '#d1d5db',
    }),
    rect(20, 116, 240, 130, 'Hero image', { fill: '#e0e7ff', radius: 14, strokeWidth: 1 }),
    rect(20, 266, 112, 100, 'Card', {
      fill: '#f3f4f6',
      radius: 12,
      strokeWidth: 1,
      stroke: '#d1d5db',
    }),
    rect(148, 266, 112, 100, 'Card', {
      fill: '#f3f4f6',
      radius: 12,
      strokeWidth: 1,
      stroke: '#d1d5db',
    }),
    text(20, 386, 200, 24, 'Recently viewed', { fontSize: 16 }),
    rect(20, 420, 240, 20, '', {
      fill: '#e5e7eb',
      radius: 10,
      strokeWidth: 0,
      stroke: 'transparent',
    }),
    rect(20, 450, 160, 20, '', {
      fill: '#e5e7eb',
      radius: 10,
      strokeWidth: 0,
      stroke: 'transparent',
    }),
    rect(60, 490, 160, 46, 'Get started', {
      fill: '#2f4de0',
      stroke: '#5b46d6',
      color: '#ffffff',
      radius: 999,
    }),
  ];
}

function brainstorm(): LibrarySpec[] {
  return [
    ellipse(-110, -50, 220, 100, 'Big question', {
      fill: '#2f4de0',
      stroke: '#5b46d6',
      color: '#ffffff',
      fontSize: 20,
    }),
    sticky(-420, -190, 'Idea one', '#fef08a', { rotation: -4 }),
    sticky(-90, -260, 'Idea two', '#fbcfe8', { rotation: 3 }),
    sticky(240, -190, 'Idea three', '#bfdbfe', { rotation: -2 }),
    sticky(-420, 100, 'Idea four', '#a7f3d0', { rotation: 2 }),
    sticky(-90, 150, 'Idea five', '#fed7aa', { rotation: -3 }),
    sticky(240, 100, 'Idea six', '#ddd6fe', { rotation: 4 }),
  ];
}

function orgChart(): LibrarySpec[] {
  const box = (x: number, y: number, label: string, fill: string) =>
    rect(x, y, 160, 64, label, { fill, radius: 12 });
  return [
    box(220, 0, 'Director', '#ddd6fe'),
    line(300, 64, 300, 110),
    line(80, 110, 520, 110),
    line(80, 110, 80, 150),
    line(300, 110, 300, 150),
    line(520, 110, 520, 150),
    box(0, 150, 'Design lead', '#bfdbfe'),
    box(220, 150, 'Engineering lead', '#a7f3d0'),
    box(440, 150, 'Product lead', '#fed7aa'),
    line(80, 214, 80, 260),
    line(300, 214, 300, 260),
    box(0, 260, 'Designer', '#ffffff'),
    box(220, 260, 'Engineer', '#ffffff'),
  ];
}

export const TEMPLATES: TemplateDef[] = [
  {
    id: 'flowchart',
    label: 'Flowchart',
    description: 'A decision flow with start and end',
    make: flowchart,
  },
  { id: 'kanban', label: 'Kanban board', description: 'To do, in progress and done', make: kanban },
  {
    id: 'mindmap',
    label: 'Mind map',
    description: 'A central idea with six branches',
    make: mindMap,
  },
  {
    id: 'swot',
    label: 'SWOT analysis',
    description: 'Strengths, weaknesses, opportunities, threats',
    make: swot,
  },
  {
    id: 'journey',
    label: 'User journey',
    description: 'Five stages from discovery to sharing',
    make: journey,
  },
  {
    id: 'retro',
    label: 'Retrospective',
    description: 'Went well, to improve, actions',
    make: retro,
  },
  {
    id: 'wireframe',
    label: 'Mobile wireframe',
    description: 'A phone screen to start designing',
    make: wireframe,
  },
  {
    id: 'brainstorm',
    label: 'Brainstorm',
    description: 'Sticky notes around a question',
    make: brainstorm,
  },
  { id: 'org', label: 'Org chart', description: 'A three-level team structure', make: orgChart },
];

/** Drag payload MIME types, so the canvas can tell library items from files. */
export const DND_ASSET = 'application/x-collabdocs-asset';
export const DND_TEMPLATE = 'application/x-collabdocs-template';
