'use client';

import {
  GripVertical,
  Image as ImageIcon,
  Circle,
  CodeXml,
  Frame,
  Diamond,
  Lock,
  LockOpen,
  MoveUpRight,
  Pencil,
  Shapes,
  Slash,
  Smile,
  Square,
  StickyNote,
  Type,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { CanvasShape, CanvasShapeKind } from '@collabdocs/crdt';
import { cn } from '@/lib/cn';
import { Layers as LayersGlyph } from 'lucide-react';
import { kindLabel } from './PropertiesPanel';

const KIND_ICON: Record<CanvasShapeKind, LucideIcon> = {
  rect: Square,
  ellipse: Circle,
  diamond: Diamond,
  sticky: StickyNote,
  text: Type,
  line: Slash,
  arrow: MoveUpRight,
  draw: Pencil,
  shape: Shapes,
  icon: Smile,
  image: ImageIcon,
  frame: Frame,
  embed: CodeXml,
};

export function layerName(shape: CanvasShape): string {
  if (shape.name.trim()) return shape.name.trim();
  const t = shape.text.trim().replace(/\s+/g, ' ');
  if (t && shape.kind !== 'line' && shape.kind !== 'arrow')
    return t.length > 28 ? `${t.slice(0, 28)}…` : t;
  if (shape.kind === 'icon') return shape.src.replace('lucide:', '') || 'Icon';
  return kindLabel(shape.kind);
}

const LAYER_MIME = 'application/x-collabdocs-layer';

export function LayersPanel({
  shapes,
  selectedIds,
  canEdit,
  onSelect,
  onRename,
  onToggleLock,
  onMove,
  onHover,
}: {
  /** Bottom to top, as stored. */
  shapes: CanvasShape[];
  selectedIds: string[];
  canEdit: boolean;
  onSelect: (id: string, additive: boolean) => void;
  onRename: (id: string, name: string) => void;
  onToggleLock: (id: string) => void;
  /** `index` counts from the bottom of the stack. */
  onMove: (id: string, index: number) => void;
  onHover: (id: string | null) => void;
}) {
  const rows = useMemo(() => [...shapes].reverse(), [shapes]);
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [drop, setDrop] = useState<{ id: string; before: boolean } | null>(null);
  const dragId = useRef<string | null>(null);

  if (rows.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-6 text-center">
        <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-subtle text-faint">
          <LayersGlyph className="h-5 w-5" />
        </span>
        <p className="text-sm font-medium">No layers yet</p>
        <p className="mt-1 text-xs text-muted">Everything you add to the canvas is listed here.</p>
      </div>
    );
  }

  function commitRename() {
    if (renaming) onRename(renaming, draft.trim());
    setRenaming(null);
  }

  function handleDrop(target: CanvasShape, before: boolean) {
    const id = dragId.current;
    dragId.current = null;
    setDrop(null);
    if (!id || id === target.id) return;
    const display = rows.filter((r) => r.id !== id);
    const at = display.findIndex((r) => r.id === target.id);
    const insertAt = before ? at : at + 1;
    onMove(id, display.length - insertAt);
  }

  return (
    <ul role="listbox" aria-label="Layers" aria-multiselectable className="space-y-0.5 p-2">
      {rows.map((shape) => {
        const Icon = KIND_ICON[shape.kind];
        const isSel = selected.has(shape.id);
        return (
          <li
            key={shape.id}
            role="option"
            aria-selected={isSel}
            draggable={canEdit && renaming !== shape.id}
            onDragStart={(e) => {
              dragId.current = shape.id;
              e.dataTransfer.setData(LAYER_MIME, shape.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragEnd={() => {
              dragId.current = null;
              setDrop(null);
            }}
            onDragOver={(e) => {
              if (!dragId.current) return;
              e.preventDefault();
              const rect = e.currentTarget.getBoundingClientRect();
              setDrop({ id: shape.id, before: e.clientY < rect.top + rect.height / 2 });
            }}
            onDrop={(e) => {
              e.preventDefault();
              const rect = e.currentTarget.getBoundingClientRect();
              handleDrop(shape, e.clientY < rect.top + rect.height / 2);
            }}
            onMouseEnter={() => onHover(shape.id)}
            onMouseLeave={() => onHover(null)}
            className={cn(
              'group relative flex h-9 items-center gap-2 rounded-[10px] pl-1 pr-1.5 text-[13px] transition-colors',
              isSel ? 'bg-brand-soft text-brand-ink' : 'hover:bg-subtle',
              drop?.id === shape.id &&
                (drop.before
                  ? 'before:absolute before:inset-x-1 before:-top-px before:h-0.5 before:rounded-full before:bg-brand'
                  : 'after:absolute after:inset-x-1 after:-bottom-px after:h-0.5 after:rounded-full after:bg-brand'),
            )}
          >
            <GripVertical
              className={cn(
                'h-3.5 w-3.5 shrink-0 text-faint',
                canEdit ? 'cursor-grab opacity-0 group-hover:opacity-100' : 'opacity-0',
              )}
              aria-hidden
            />
            <button
              type="button"
              onClick={(e) => onSelect(shape.id, e.shiftKey || e.metaKey || e.ctrlKey)}
              onDoubleClick={() => {
                if (!canEdit) return;
                setRenaming(shape.id);
                setDraft(layerName(shape));
              }}
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
            >
              <Icon className={cn('h-4 w-4 shrink-0', isSel ? 'text-brand-ink' : 'text-muted')} />
              {renaming === shape.id ? (
                <input
                  autoFocus
                  value={draft}
                  maxLength={60}
                  aria-label="Layer name"
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') commitRename();
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                  className="h-6 min-w-0 flex-1 rounded-md border border-brand bg-surface px-1.5 text-[13px] text-fg focus:outline-none"
                />
              ) : (
                <span className="truncate font-medium">{layerName(shape)}</span>
              )}
            </button>
            <button
              type="button"
              disabled={!canEdit}
              aria-label={shape.locked ? `Unlock ${layerName(shape)}` : `Lock ${layerName(shape)}`}
              onClick={() => onToggleLock(shape.id)}
              className={cn(
                'flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-opacity hover:bg-hover disabled:pointer-events-none',
                shape.locked
                  ? 'text-brand-ink opacity-100'
                  : 'text-faint opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
              )}
            >
              {shape.locked ? (
                <Lock className="h-3.5 w-3.5" />
              ) : (
                <LockOpen className="h-3.5 w-3.5" />
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
