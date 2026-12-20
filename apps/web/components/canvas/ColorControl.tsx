'use client';

import { Check, Pipette } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { INK_DARK, INK_LIGHT } from '@/lib/canvas/style';
import { Popover, PopoverContent, PopoverTrigger } from '../ui';

const CHECKER =
  'conic-gradient(rgb(var(--line-strong)) 25%, rgb(var(--surface)) 0 50%, rgb(var(--line-strong)) 0 75%, rgb(var(--surface)) 0) 0 0 / 8px 8px';

/** A round colour chip. `auto` shows the theme ink split in two; `transparent` shows a checker. */
export function ColorSwatch({ color, className }: { color: string; className?: string }) {
  const style =
    color === 'transparent'
      ? { background: CHECKER }
      : color === 'auto'
        ? { background: `linear-gradient(135deg, ${INK_LIGHT} 50%, ${INK_DARK} 50%)` }
        : { backgroundColor: color };
  return (
    <span
      aria-hidden
      style={style}
      className={cn('inline-block h-5 w-5 rounded-full ring-1 ring-inset ring-black/10', className)}
    />
  );
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function toHex6(color: string): string {
  if (!HEX.test(color)) return '#7059f0';
  if (color.length === 4) return `#${[...color.slice(1)].map((c) => c + c).join('')}`;
  return color.toLowerCase();
}

export function ColorPopover({
  label,
  value,
  onChange,
  swatches,
  trigger,
  side = 'left',
  align = 'start',
  disabled,
}: {
  label: string;
  value: string;
  onChange: (color: string) => void;
  swatches: readonly string[];
  trigger: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value === 'auto' || value === 'transparent' ? '' : value), [value]);

  function commitDraft() {
    const v = draft.trim();
    const withHash = v.startsWith('#') ? v : `#${v}`;
    if (HEX.test(withHash)) onChange(withHash.toLowerCase());
    else setDraft(value === 'auto' || value === 'transparent' ? '' : value);
  }

  return (
    <Popover>
      <PopoverTrigger asChild disabled={disabled}>
        {trigger}
      </PopoverTrigger>
      <PopoverContent side={side} align={align} sideOffset={12} className="w-[236px]">
        <p className="mb-2 text-xs font-semibold text-muted">{label}</p>
        <div role="listbox" aria-label={label} className="grid grid-cols-6 gap-1.5">
          {swatches.map((c) => {
            const selected = c.toLowerCase() === value.toLowerCase();
            return (
              <button
                key={c}
                type="button"
                role="option"
                aria-selected={selected}
                aria-label={c === 'auto' ? 'Automatic ink' : c === 'transparent' ? 'No colour' : c}
                title={c === 'auto' ? 'Automatic' : c === 'transparent' ? 'None' : c}
                onClick={() => onChange(c)}
                className={cn(
                  'relative flex h-8 w-8 items-center justify-center rounded-lg transition-transform hover:scale-110',
                  selected && 'ring-2 ring-brand ring-offset-2 ring-offset-surface',
                )}
              >
                <ColorSwatch color={c} className="h-7 w-7 rounded-lg" />
                {selected ? (
                  <Check
                    className="absolute h-3.5 w-3.5 text-white mix-blend-difference"
                    strokeWidth={3}
                  />
                ) : null}
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex items-center gap-2">
          <label className="relative flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line-strong bg-surface text-muted hover:bg-subtle">
            <Pipette className="h-4 w-4" />
            <input
              type="color"
              aria-label={`${label} custom colour`}
              value={toHex6(value)}
              onChange={(e) => onChange(e.target.value)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </label>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') commitDraft();
            }}
            placeholder="#7059F0"
            maxLength={7}
            aria-label={`${label} hex value`}
            className="h-8 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-2.5 font-mono text-xs uppercase focus:border-brand focus:outline-none focus:shadow-ring"
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}
