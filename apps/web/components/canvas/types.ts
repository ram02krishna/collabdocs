import {
  Diamond,
  Eraser,
  Hand,
  ImagePlus,
  Circle,
  MousePointer2,
  MoveUpRight,
  Pencil,
  Square,
  StickyNote,
  Type,
  Slash,
  type LucideIcon,
} from 'lucide-react';

export type Tool =
  | 'select'
  | 'hand'
  | 'rect'
  | 'diamond'
  | 'ellipse'
  | 'arrow'
  | 'line'
  | 'draw'
  | 'text'
  | 'sticky'
  | 'image'
  | 'eraser';

export interface ToolDef {
  id: Tool;
  label: string;
  key: string;
  Icon: LucideIcon;
  /** Tools that create or change content are unavailable to viewers. */
  edits: boolean;
}

export const TOOLS: ToolDef[] = [
  { id: 'select', label: 'Select', key: 'V', Icon: MousePointer2, edits: false },
  { id: 'hand', label: 'Hand (pan)', key: 'H', Icon: Hand, edits: false },
  { id: 'rect', label: 'Rectangle', key: 'R', Icon: Square, edits: true },
  { id: 'diamond', label: 'Diamond', key: 'D', Icon: Diamond, edits: true },
  { id: 'ellipse', label: 'Ellipse', key: 'O', Icon: Circle, edits: true },
  { id: 'arrow', label: 'Arrow', key: 'A', Icon: MoveUpRight, edits: true },
  { id: 'line', label: 'Line', key: 'L', Icon: Slash, edits: true },
  { id: 'draw', label: 'Pencil', key: 'P', Icon: Pencil, edits: true },
  { id: 'text', label: 'Text', key: 'T', Icon: Type, edits: true },
  { id: 'sticky', label: 'Sticky note', key: 'S', Icon: StickyNote, edits: true },
  { id: 'image', label: 'Image', key: 'I', Icon: ImagePlus, edits: true },
  { id: 'eraser', label: 'Eraser', key: 'E', Icon: Eraser, edits: true },
];

export const TOOL_BY_KEY = new Map(TOOLS.map((t) => [t.key.toLowerCase(), t.id]));

export type BoardMode = 'clean' | 'sketch' | 'chalkboard';

export interface CanvasSettings {
  grid: boolean;
  snap: boolean;
  guides: boolean;
  /** `true`: mouse wheel zooms. `false`: wheel pans and Ctrl/Cmd + wheel zooms. */
  scrollZoom: boolean;
  boardMode: BoardMode;
  monochrome: boolean;
  randomColors: boolean;
}

export const DEFAULT_SETTINGS: CanvasSettings = {
  grid: false,
  snap: false,
  guides: true,
  scrollZoom: false,
  boardMode: 'clean',
  monochrome: false,
  randomColors: false,
};

export const GRID_SIZE = 20;
export const SNAP_SIZE = 10;
