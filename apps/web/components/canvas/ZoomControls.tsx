'use client';

import { Maximize, Minus, Plus, Redo2, ScanSearch, Undo2 } from 'lucide-react';
import { Fragment } from 'react';
import { IconButton, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../ui';

export function ZoomControls({
  zoom,
  canUndo,
  canRedo,
  canEdit,
  hasSelection,
  onUndo,
  onRedo,
  onZoomIn,
  onZoomOut,
  onReset,
  onFit,
  onFitSelection,
}: {
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
  canEdit: boolean;
  hasSelection: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  onFit: () => void;
  onFitSelection: () => void;
}) {
  return (
    <div className="pointer-events-auto absolute bottom-3 left-3 z-30 flex items-center gap-0.5 rounded-2xl bg-surface/95 p-1 shadow-float backdrop-blur max-sm:bottom-[4.25rem]">
      <IconButton
        label="Undo"
        shortcut="⌘Z"
        tooltipSide="top"
        disabled={!canEdit || !canUndo}
        onClick={onUndo}
      >
        <Undo2 className="h-4 w-4" />
      </IconButton>
      <IconButton
        label="Redo"
        shortcut="⇧⌘Z"
        tooltipSide="top"
        disabled={!canEdit || !canRedo}
        onClick={onRedo}
      >
        <Redo2 className="h-4 w-4" />
      </IconButton>
      <span className="mx-1 h-5 w-px bg-line" aria-hidden />
      <IconButton label="Zoom out" shortcut="−" tooltipSide="top" onClick={onZoomOut}>
        <Minus className="h-4 w-4" />
      </IconButton>
      <Menu>
        <MenuTrigger asChild>
          <button
            type="button"
            aria-label="Zoom options"
            className="h-8 min-w-[3.4rem] rounded-[10px] px-1.5 text-xs font-semibold tabular-nums text-fg transition-colors hover:bg-subtle"
          >
            {Math.round(zoom * 100)}%
          </button>
        </MenuTrigger>
        <MenuContent side="top" align="center" className="min-w-[220px]">
          {[
            {
              label: 'Zoom in',
              shortcut: '⌘ +',
              icon: <Plus className="h-4 w-4" />,
              run: onZoomIn,
            },
            {
              label: 'Zoom out',
              shortcut: '⌘ −',
              icon: <Minus className="h-4 w-4" />,
              run: onZoomOut,
            },
          ].map((item) => (
            <Fragment key={item.label}>
              <MenuItem icon={item.icon} shortcut={item.shortcut} onSelect={item.run}>
                {item.label}
              </MenuItem>
            </Fragment>
          ))}
          <MenuSeparator />
          <MenuItem icon={<ScanSearch className="h-4 w-4" />} shortcut="⌘ 0" onSelect={onReset}>
            Zoom to 100%
          </MenuItem>
          <MenuItem icon={<Maximize className="h-4 w-4" />} shortcut="⇧ 1" onSelect={onFit}>
            Zoom to fit
          </MenuItem>
          <MenuItem
            icon={<Maximize className="h-4 w-4" />}
            shortcut="⇧ 2"
            disabled={!hasSelection}
            onSelect={onFitSelection}
          >
            Zoom to selection
          </MenuItem>
        </MenuContent>
      </Menu>
      <IconButton label="Zoom in" shortcut="+" tooltipSide="top" onClick={onZoomIn}>
        <Plus className="h-4 w-4" />
      </IconButton>
    </div>
  );
}
