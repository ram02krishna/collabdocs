'use client';

import type { SlashCommandItem } from '@/lib/collab/slashCommands';

interface SlashMenuProps {
  items: SlashCommandItem[];
  selectedIndex: number;
  position: { top: number; left: number };
  onSelect: (item: SlashCommandItem) => void;
}

export function SlashMenu({ items, selectedIndex, position, onSelect }: SlashMenuProps) {
  if (items.length === 0) {
    return (
      <div
        role="listbox"
        aria-label="Slash commands"
        style={{ top: position.top, left: position.left }}
        className="fixed z-40 w-64 rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-500 shadow-xl dark:border-slate-700 dark:bg-slate-900"
      >
        No matching blocks
      </div>
    );
  }

  return (
    <div
      role="listbox"
      aria-label="Slash commands"
      style={{ top: position.top, left: position.left }}
      className="fixed z-40 max-h-72 w-72 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900"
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
            className={`flex w-full flex-col rounded-md px-2.5 py-1.5 text-left transition ${
              active
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <span className="text-sm font-medium">{item.label}</span>
            <span
              className={`text-xs ${
                active ? 'text-slate-300 dark:text-slate-600' : 'text-slate-500'
              }`}
            >
              {item.description}
            </span>
          </button>
        );
      })}
    </div>
  );
}
