'use client';

import {
  ChevronDown,
  ChevronsDown,
  ChevronsUp,
  ChevronUp,
  Copy,
  Layers,
  Lock,
  LockOpen,
  Minus,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type { CanvasShape, CanvasShapeKind, CanvasShapePatch } from '@collabdocs/crdt';
import type { Rect } from '@/lib/canvas/geometry';
import { FILL_SWATCHES, STROKE_SWATCHES } from '@/lib/canvas/style';
import type { ReorderMode } from '@/lib/collab/canvasClient';
import { IconButton, Menu, MenuContent, MenuItem, MenuTrigger } from '../ui';
import { ColorPopover, ColorSwatch } from './ColorControl';

const FILLABLE = new Set<CanvasShapeKind>([
  'rect',
  'ellipse',
  'diamond',
  'sticky',
  'text',
  'shape',
  'icon',
]);
const STROKABLE = new Set<CanvasShapeKind>([
  'rect',
  'ellipse',
  'diamond',
  'shape',
  'icon',
  'line',
  'arrow',
  'draw',
  'image',
]);
const TEXTUAL = new Set<CanvasShapeKind>(['rect', 'ellipse', 'diamond', 'sticky', 'text', 'shape']);

const WIDTH = 330;

/** A small toolbar that floats just above (or below) the current selection. */
export function ContextToolbar({
  shapes,
  anchor,
  container,
  onChange,
  onReorder,
  onDuplicate,
  onToggleLock,
  onDelete,
  onEditText,
}: {
  shapes: CanvasShape[];
  /** Selection bounds in screen space. */
  anchor: Rect;
  container: { width: number; height: number };
  onChange: (patch: CanvasShapePatch, coalesce?: string) => void;
  onReorder: (mode: ReorderMode) => void;
  onDuplicate: () => void;
  onToggleLock: () => void;
  onDelete: () => void;
  onEditText: () => void;
}) {
  const first = shapes[0]!;
  const fillable = shapes.some((s) => FILLABLE.has(s.kind));
  const strokable = shapes.some((s) => STROKABLE.has(s.kind));
  const textual = shapes.some((s) => TEXTUAL.has(s.kind));
  const allLocked = shapes.every((s) => s.locked);
  const single = shapes.length === 1 ? first : null;

  const width = Math.min(WIDTH, container.width - 16);
  const cx = Math.min(
    Math.max(anchor.x + anchor.width / 2, width / 2 + 8),
    Math.max(width / 2 + 8, container.width - width / 2 - 8),
  );
  // Sits above the rotation handle (26px stem + 6px knob); falls below the selection near the top edge.
  const above = anchor.y - 80;
  const top = above >= 64 ? above : Math.min(anchor.y + anchor.height + 18, container.height - 120);

  return (
    <div
      className="pointer-events-none absolute z-20"
      style={{
        left: cx,
        top: Math.max(64, top),
        transform: 'translateX(-50%)',
        width: 'max-content',
        maxWidth: container.width - 16,
      }}
    >
      <div
        role="toolbar"
        aria-label="Selection tools"
        className="pointer-events-auto flex max-w-full overflow-x-auto animate-pop-in items-center gap-0.5 rounded-2xl bg-surface p-1 shadow-float"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {fillable ? (
          <ColorPopover
            label="Fill"
            value={first.fill}
            swatches={FILL_SWATCHES}
            side="bottom"
            align="center"
            onChange={(fill) => onChange({ fill })}
            trigger={
              <IconButton label="Fill colour" tooltipSide="top" className="h-8 w-8">
                <ColorSwatch color={first.fill} className="h-[18px] w-[18px]" />
              </IconButton>
            }
          />
        ) : null}
        {strokable ? (
          <ColorPopover
            label="Stroke"
            value={first.stroke}
            swatches={STROKE_SWATCHES}
            side="bottom"
            align="center"
            onChange={(stroke) => onChange({ stroke })}
            trigger={
              <IconButton label="Stroke colour" tooltipSide="top" className="h-8 w-8">
                <span
                  className="flex h-[18px] w-[18px] items-center justify-center rounded-full border-[2.5px]"
                  style={{ borderColor: first.stroke === 'auto' ? 'rgb(var(--fg))' : first.stroke }}
                />
              </IconButton>
            }
          />
        ) : null}
        {textual ? (
          <>
            <span className="mx-1 h-5 w-px bg-line" aria-hidden />
            <IconButton
              label="Smaller text"
              tooltipSide="top"
              onClick={() => onChange({ fontSize: Math.max(8, first.fontSize - 2) }, 'fontSize')}
            >
              <Minus className="h-3.5 w-3.5" />
            </IconButton>
            <span
              className="w-7 text-center text-xs font-semibold tabular-nums text-muted"
              aria-label={`Font size ${first.fontSize}`}
            >
              {Math.round(first.fontSize)}
            </span>
            <IconButton
              label="Larger text"
              tooltipSide="top"
              onClick={() => onChange({ fontSize: Math.min(160, first.fontSize + 2) }, 'fontSize')}
            >
              <Plus className="h-3.5 w-3.5" />
            </IconButton>
            {single ? (
              <IconButton label="Edit text" shortcut="Enter" tooltipSide="top" onClick={onEditText}>
                <Pencil className="h-4 w-4" />
              </IconButton>
            ) : null}
          </>
        ) : null}
        <span className="mx-1 h-5 w-px bg-line" aria-hidden />
        <Menu>
          <MenuTrigger asChild>
            <IconButton label="Arrange" tooltipSide="top">
              <Layers className="h-4 w-4" />
            </IconButton>
          </MenuTrigger>
          <MenuContent side="bottom" align="center" className="min-w-[220px]">
            <MenuItem
              icon={<ChevronsUp className="h-4 w-4" />}
              shortcut="⇧⌘]"
              onSelect={() => onReorder('front')}
            >
              Bring to front
            </MenuItem>
            <MenuItem
              icon={<ChevronUp className="h-4 w-4" />}
              shortcut="⌘]"
              onSelect={() => onReorder('forward')}
            >
              Bring forward
            </MenuItem>
            <MenuItem
              icon={<ChevronDown className="h-4 w-4" />}
              shortcut="⌘["
              onSelect={() => onReorder('backward')}
            >
              Send backward
            </MenuItem>
            <MenuItem
              icon={<ChevronsDown className="h-4 w-4" />}
              shortcut="⇧⌘["
              onSelect={() => onReorder('back')}
            >
              Send to back
            </MenuItem>
          </MenuContent>
        </Menu>
        <IconButton label="Duplicate" shortcut="⌘D" tooltipSide="top" onClick={onDuplicate}>
          <Copy className="h-4 w-4" />
        </IconButton>
        <IconButton
          label={allLocked ? 'Unlock' : 'Lock'}
          shortcut="⇧⌘L"
          tooltipSide="top"
          active={allLocked}
          onClick={onToggleLock}
        >
          {allLocked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
        </IconButton>
        <IconButton label="Delete" shortcut="⌫" tone="danger" tooltipSide="top" onClick={onDelete}>
          <Trash2 className="h-4 w-4" />
        </IconButton>
      </div>
    </div>
  );
}
