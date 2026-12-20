'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import type { SlashCommandItem } from '@/lib/collab/slashCommands';

interface SlashMenuProps {
  items: SlashCommandItem[];
  selectedIndex: number;
  position: { top: number; left: number };
  onSelect: (item: SlashCommandItem) => void;
}

const MARGIN = 8;

export function SlashMenu({ items, selectedIndex, position, onSelect }: SlashMenuProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [placed, setPlaced] = useState(position);

  // Keep the menu inside the viewport: shift left near the right edge, flip above near the bottom.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const maxLeft = window.innerWidth - width - MARGIN;
    const left = Math.max(MARGIN, Math.min(position.left, maxLeft));
    const fitsBelow = position.top + height + MARGIN <= window.innerHeight;
    // position.top is the caret bottom + 6px; flipping puts the menu above the caret line.
    const top = fitsBelow ? position.top : Math.max(MARGIN, position.top - height - 32);
    setPlaced({ top, left });
  }, [position.top, position.left, items.length]);

  useEffect(() => {
    ref.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  const base = 'fixed z-50 animate-pop-in rounded-2xl bg-surface shadow-pop';

  if (items.length === 0) {
    return (
      <div
        ref={ref}
        role="listbox"
        aria-label="Slash commands"
        style={{ top: placed.top, left: placed.left }}
        className={cn(base, 'w-64 p-3 text-xs text-muted')}
      >
        No matching blocks
      </div>
    );
  }

  return (
    <div
      ref={ref}
      role="listbox"
      aria-label="Slash commands"
      style={{ top: placed.top, left: placed.left }}
      className={cn(base, 'max-h-72 w-72 max-w-[calc(100vw-1rem)] overflow-y-auto p-1.5')}
    >
      {items.map((item, idx) => {
        const active = idx === selectedIndex;
        return (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={active}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(item);
            }}
            className={cn(
              'flex w-full flex-col rounded-[10px] px-3 py-2 text-left transition',
              active ? 'bg-brand-soft text-brand-ink' : 'hover:bg-subtle',
            )}
          >
            <span className="text-sm font-medium">{item.label}</span>
            <span className={cn('text-xs', active ? 'text-brand-ink/75' : 'text-muted')}>
              {item.description}
            </span>
          </button>
        );
      })}
    </div>
  );
}
