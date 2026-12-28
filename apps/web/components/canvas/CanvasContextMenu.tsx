'use client';

import * as ContextMenu from '@radix-ui/react-context-menu';
import {
  ChevronDown,
  ChevronsDown,
  ChevronsUp,
  ChevronUp,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Lock,
  LockOpen,
  Maximize,
  MousePointerSquareDashed,
  Scissors,
  Trash2,
  Group,
  Ungroup,
  FlipHorizontal2,
  FlipVertical2,
  Paintbrush,
  PaintBucket,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import type { ReorderMode } from '@/lib/collab/canvasClient';

const item =
  'flex cursor-pointer select-none items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-sm outline-none transition-colors data-[disabled]:pointer-events-none data-[disabled]:opacity-40 data-[highlighted]:bg-subtle';

function Item({
  icon,
  label,
  shortcut,
  onSelect,
  disabled,
  danger,
}: {
  icon: ReactNode;
  label: string;
  shortcut?: string;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <ContextMenu.Item
      disabled={disabled}
      onSelect={onSelect}
      className={cn(item, danger && 'text-danger data-[highlighted]:bg-danger-soft')}
    >
      <span className={cn('flex h-4 w-4 items-center justify-center', !danger && 'text-muted')}>
        {icon}
      </span>
      <span className="flex-1">{label}</span>
      {shortcut ? <span className="text-xs font-medium text-faint">{shortcut}</span> : null}
    </ContextMenu.Item>
  );
}

const Sep = () => <ContextMenu.Separator className="-mx-1.5 my-1.5 h-px bg-line" />;

export function CanvasContextMenu({
  children,
  canEdit,
  hasSelection,
  allLocked,
  onCopy,
  onCut,
  onPaste,
  onDuplicate,
  onGroup,
  onUngroup,
  onFlip,
  onCopyStyle,
  onPasteStyle,
  onReorder,
  onToggleLock,
  onDelete,
  onSelectAll,
  onFit,
}: {
  children: ReactNode;
  canEdit: boolean;
  hasSelection: boolean;
  allLocked: boolean;
  onCopy: () => void;
  onCut: () => void;
  onPaste: () => void;
  onDuplicate: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onFlip: (axis: 'x' | 'y') => void;
  onCopyStyle: () => void;
  onPasteStyle: () => void;
  onReorder: (mode: ReorderMode) => void;
  onToggleLock: () => void;
  onDelete: () => void;
  onSelectAll: () => void;
  onFit: () => void;
}) {
  const edit = canEdit && hasSelection;
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content
          collisionPadding={12}
          className="z-[70] min-w-[230px] animate-pop-in rounded-2xl bg-surface p-1.5 shadow-pop focus-visible:ring-0 focus-visible:ring-offset-0"
        >
          <Item
            icon={<Copy className="h-4 w-4" />}
            label="Copy"
            shortcut="⌘C"
            disabled={!hasSelection}
            onSelect={onCopy}
          />
          <Item
            icon={<Scissors className="h-4 w-4" />}
            label="Cut"
            shortcut="⌘X"
            disabled={!edit}
            onSelect={onCut}
          />
          <Item
            icon={<ClipboardPaste className="h-4 w-4" />}
            label="Paste"
            shortcut="⌘V"
            disabled={!canEdit}
            onSelect={onPaste}
          />
          <Item
            icon={<CopyPlus className="h-4 w-4" />}
            label="Duplicate"
            shortcut="⌘D"
            disabled={!edit}
            onSelect={onDuplicate}
          />
          <Item
            icon={<Group className="h-4 w-4" />}
            label="Group"
            shortcut="⌘G"
            disabled={!edit}
            onSelect={onGroup}
          />
          <Item
            icon={<Ungroup className="h-4 w-4" />}
            label="Ungroup"
            shortcut="⇧⌘G"
            disabled={!edit}
            onSelect={onUngroup}
          />
          <Item
            icon={<FlipHorizontal2 className="h-4 w-4" />}
            label="Flip horizontal"
            shortcut="⇧H"
            disabled={!edit}
            onSelect={() => onFlip('x')}
          />
          <Item
            icon={<FlipVertical2 className="h-4 w-4" />}
            label="Flip vertical"
            shortcut="⇧V"
            disabled={!edit}
            onSelect={() => onFlip('y')}
          />
          <Item
            icon={<Paintbrush className="h-4 w-4" />}
            label="Copy style"
            shortcut="⌥⌘C"
            disabled={!hasSelection}
            onSelect={onCopyStyle}
          />
          <Item
            icon={<PaintBucket className="h-4 w-4" />}
            label="Paste style"
            shortcut="⌥⌘V"
            disabled={!edit}
            onSelect={onPasteStyle}
          />
          <Sep />
          <Item
            icon={<ChevronsUp className="h-4 w-4" />}
            label="Bring to front"
            shortcut="⇧⌘]"
            disabled={!edit}
            onSelect={() => onReorder('front')}
          />
          <Item
            icon={<ChevronUp className="h-4 w-4" />}
            label="Bring forward"
            shortcut="⌘]"
            disabled={!edit}
            onSelect={() => onReorder('forward')}
          />
          <Item
            icon={<ChevronDown className="h-4 w-4" />}
            label="Send backward"
            shortcut="⌘["
            disabled={!edit}
            onSelect={() => onReorder('backward')}
          />
          <Item
            icon={<ChevronsDown className="h-4 w-4" />}
            label="Send to back"
            shortcut="⇧⌘["
            disabled={!edit}
            onSelect={() => onReorder('back')}
          />
          <Sep />
          <Item
            icon={allLocked ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            label={allLocked ? 'Unlock' : 'Lock'}
            shortcut="⇧⌘L"
            disabled={!edit}
            onSelect={onToggleLock}
          />
          <Item
            icon={<Trash2 className="h-4 w-4" />}
            label="Delete"
            shortcut="⌫"
            danger
            disabled={!edit}
            onSelect={onDelete}
          />
          <Sep />
          <Item
            icon={<MousePointerSquareDashed className="h-4 w-4" />}
            label="Select all"
            shortcut="⌘A"
            onSelect={onSelectAll}
          />
          <Item
            icon={<Maximize className="h-4 w-4" />}
            label="Zoom to fit"
            shortcut="⇧1"
            onSelect={onFit}
          />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
