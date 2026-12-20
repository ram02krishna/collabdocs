'use client';

import { Lock, LockOpen } from 'lucide-react';
import { Fragment } from 'react';
import { cn } from '@/lib/cn';
import { IconButton } from '../ui';
import { TOOLS, type Tool } from './types';

const GROUP_BREAKS = new Set<Tool>(['rect', 'text', 'eraser']);

export function FloatingToolbar({
  tool,
  onToolChange,
  canEdit,
  toolLocked,
  onToggleLock,
}: {
  tool: Tool;
  onToolChange: (tool: Tool) => void;
  canEdit: boolean;
  toolLocked: boolean;
  onToggleLock: () => void;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Drawing tools"
      className={cn(
        'pointer-events-auto absolute z-30 flex max-w-[calc(100%-1.5rem)] items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-2xl bg-surface/95 p-1 shadow-float backdrop-blur',
        'inset-x-0 top-3 mx-auto w-fit animate-slide-up',
        'max-sm:bottom-3 max-sm:top-auto',
      )}
    >
      {TOOLS.map((t) => {
        const disabled = t.edits && !canEdit;
        const active = tool === t.id;
        return (
          <Fragment key={t.id}>
            {GROUP_BREAKS.has(t.id) ? (
              <span className="mx-1 h-5 w-px shrink-0 bg-line" aria-hidden />
            ) : null}
            <IconButton
              label={t.label}
              shortcut={t.key}
              size="lg"
              active={active}
              disabled={disabled}
              onClick={() => onToolChange(t.id)}
              className={cn(
                'relative h-9 w-9 rounded-xl',
                active && 'bg-brand text-brand-fg hover:bg-brand hover:text-brand-fg',
              )}
            >
              <t.Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.4 : 2} />
              <span
                aria-hidden
                className={cn(
                  'pointer-events-none absolute bottom-0.5 right-1 text-[9px] font-semibold leading-none',
                  active ? 'text-brand-fg/80' : 'text-faint',
                )}
              >
                {t.key}
              </span>
            </IconButton>
          </Fragment>
        );
      })}
      <span className="mx-1 h-5 w-px shrink-0 bg-line" aria-hidden />
      <IconButton
        label={toolLocked ? 'Tool lock on: stay on tool' : 'Tool lock off'}
        shortcut="Q"
        size="lg"
        active={toolLocked}
        disabled={!canEdit}
        onClick={onToggleLock}
        className="relative h-9 w-9 rounded-xl"
      >
        {toolLocked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute bottom-0.5 right-1 text-[9px] font-semibold leading-none',
            toolLocked ? 'text-brand-ink/80' : 'text-faint',
          )}
        >
          Q
        </span>
      </IconButton>
    </div>
  );
}
