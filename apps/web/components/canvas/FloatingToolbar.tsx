'use client';

import { Lock, LockOpen, Shapes, Sparkles } from 'lucide-react';
import { Fragment } from 'react';
import { cn } from '@/lib/cn';
import { IconButton, Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '../ui';
import { TOOLS, type Tool } from './types';

const GROUP_BREAKS = new Set<Tool>(['rect', 'text']);

export function FloatingToolbar({
  tool,
  onToolChange,
  canEdit,
  toolLocked,
  onToggleLock,
  onGenerate,
}: {
  tool: Tool;
  onToolChange: (tool: Tool) => void;
  canEdit: boolean;
  toolLocked: boolean;
  onToggleLock: () => void;
  onGenerate: () => void;
}) {
  const extra = TOOLS.filter((t) => t.more);
  const current = extra.find((t) => t.id === tool);
  const MoreIcon = current?.Icon ?? Shapes;
  return (
    <div
      role="toolbar"
      aria-label="Drawing tools"
      className={cn(
        'pointer-events-auto absolute z-30 flex max-w-[calc(100%-1.5rem)] items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-2xl bg-surface/95 p-1 shadow-float backdrop-blur',
        'inset-x-0 top-3 mx-auto w-fit animate-slide-up',
        // Phones wrap to a second row, so no tool is hidden off screen.
        'max-sm:bottom-3 max-sm:top-auto max-sm:flex-wrap max-sm:justify-center max-sm:overflow-visible',
      )}
    >
      {TOOLS.filter((t) => !t.more).map((t) => {
        const disabled = t.edits && !canEdit;
        const active = tool === t.id;
        return (
          <Fragment key={t.id}>
            {GROUP_BREAKS.has(t.id) ? (
              <span className="mx-1 h-5 w-px shrink-0 bg-line max-sm:hidden" aria-hidden />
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
                  'pointer-events-none absolute bottom-0.5 right-1 text-xs font-semibold leading-none max-sm:hidden',
                  active ? 'text-brand-fg/80' : 'text-faint',
                )}
              >
                {t.key}
              </span>
            </IconButton>
          </Fragment>
        );
      })}
      <Menu>
        <MenuTrigger asChild>
          <IconButton
            label="More tools"
            size="lg"
            active={Boolean(current)}
            className={cn(
              'h-9 w-9 rounded-xl',
              current && 'bg-brand text-brand-fg hover:bg-brand hover:text-brand-fg',
            )}
          >
            <MoreIcon className="h-[18px] w-[18px]" />
          </IconButton>
        </MenuTrigger>
        {/* Keep focus off the trigger on close, so canvas shortcuts work right away. */}
        <MenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
          {extra.map((t) => (
            <MenuItem
              key={t.id}
              icon={<t.Icon className="h-4 w-4" />}
              shortcut={t.key || undefined}
              disabled={t.edits && !canEdit}
              onSelect={() => onToolChange(t.id)}
            >
              {t.label}
            </MenuItem>
          ))}
          {canEdit ? (
            <>
              <MenuLabel>Generate</MenuLabel>
              <MenuItem icon={<Sparkles className="h-4 w-4" />} onSelect={onGenerate}>
                Text to diagram
              </MenuItem>
            </>
          ) : null}
        </MenuContent>
      </Menu>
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
            'pointer-events-none absolute bottom-0.5 right-1 text-xs font-semibold leading-none max-sm:hidden',
            toolLocked ? 'text-brand-ink/80' : 'text-faint',
          )}
        >
          Q
        </span>
      </IconButton>
    </div>
  );
}
