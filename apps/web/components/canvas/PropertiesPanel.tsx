'use client';

import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceBetween,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceBetween,
  ChevronDown,
  ChevronsDown,
  ChevronsUp,
  ChevronUp,
  Copy,
  Download,
  Keyboard,
  Lock,
  LockOpen,
  Palette,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type {
  CanvasFontFamily,
  CanvasShape,
  CanvasShapeKind,
  CanvasShapePatch,
  CanvasStrokeStyle,
  CanvasTextAlign,
} from '@collabdocs/crdt';
import { cn } from '@/lib/cn';
import type { AlignMode } from '@/lib/canvas/geometry';
import {
  FILL_SWATCHES,
  FONT_LABELS,
  FONT_STACKS,
  STROKE_SWATCHES,
  STROKE_WIDTHS,
  type DrawStyle,
} from '@/lib/canvas/style';
import type { ReorderMode } from '@/lib/collab/canvasClient';
import { Button, IconButton, Segmented, Switch } from '../ui';
import { ColorPopover, ColorSwatch } from './ColorControl';
import { GRID_SIZE, type BoardMode, type CanvasSettings } from './types';

const KIND_LABEL: Record<CanvasShapeKind, string> = {
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  diamond: 'Diamond',
  sticky: 'Sticky note',
  text: 'Text',
  line: 'Line',
  arrow: 'Arrow',
  draw: 'Drawing',
  shape: 'Shape',
  icon: 'Icon',
  image: 'Image',
};

export function kindLabel(kind: CanvasShapeKind): string {
  return KIND_LABEL[kind];
}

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
const DASHABLE = new Set<CanvasShapeKind>([
  'rect',
  'ellipse',
  'diamond',
  'shape',
  'line',
  'arrow',
  'draw',
]);
const ROUNDABLE = new Set<CanvasShapeKind>(['rect', 'sticky', 'image', 'text']);
const TEXTUAL = new Set<CanvasShapeKind>(['rect', 'ellipse', 'diamond', 'sticky', 'text', 'shape']);
const LINEAR = new Set<CanvasShapeKind>(['line', 'arrow', 'draw']);

/* -------------------------------------------------------------------------------------------- */
/* Small building blocks                                                                         */
/* -------------------------------------------------------------------------------------------- */

function Section({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="border-t border-line px-4 py-3 first:border-t-0">
      <div className="mb-2.5 flex items-center justify-between">
        <h3 className="text-xs font-semibold text-muted">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function NumberField({
  label,
  value,
  onCommit,
  min,
  max,
  step = 1,
  suffix,
  disabled,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
}) {
  const shown = String(Math.round(value * 10) / 10);
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);

  function commit(raw: string) {
    const n = Number.parseFloat(raw);
    if (!Number.isFinite(n)) {
      setDraft(shown);
      return;
    }
    const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
    onCommit(clamped);
    setDraft(String(Math.round(clamped * 10) / 10));
  }

  return (
    <label className="group flex h-8 items-center gap-1.5 rounded-lg bg-subtle px-2 transition-shadow focus-within:bg-surface focus-within:shadow-[0_0_0_1.5px_rgb(var(--brand))]">
      <span className="w-3 shrink-0 text-[11px] font-semibold text-faint">{label}</span>
      <input
        value={draft}
        disabled={disabled}
        inputMode="decimal"
        aria-label={
          label === 'W' ? 'Width' : label === 'H' ? 'Height' : label === '°' ? 'Rotation' : label
        }
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const delta = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
            commit(String((Number.parseFloat(draft) || 0) + delta));
          } else if (e.key === 'Escape') {
            setDraft(shown);
            e.currentTarget.blur();
          }
        }}
        className="min-w-0 flex-1 bg-transparent text-right text-xs font-medium tabular-nums focus:outline-none disabled:opacity-50"
      />
      {suffix ? <span className="text-[11px] text-faint">{suffix}</span> : null}
    </label>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step = 1,
  suffix = '',
  onChange,
  disabled,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        className="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        style={{ '--fill': `${Math.min(100, Math.max(0, pct))}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
        onKeyDown={(e) => e.stopPropagation()}
      />
      <span className="w-11 shrink-0 text-right text-xs font-medium tabular-nums text-muted">
        {Math.round(value)}
        {suffix}
      </span>
    </div>
  );
}

function QuickColors({
  label,
  value,
  onChange,
  quick,
  all,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (c: string) => void;
  quick: readonly string[];
  all: readonly string[];
  disabled?: boolean;
}) {
  const custom = !quick.some((c) => c.toLowerCase() === value.toLowerCase());
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      {quick.map((c) => (
        <button
          key={c}
          type="button"
          disabled={disabled}
          aria-label={
            c === 'auto'
              ? `${label} automatic`
              : c === 'transparent'
                ? `${label} none`
                : `${label} ${c}`
          }
          aria-pressed={c.toLowerCase() === value.toLowerCase()}
          onClick={() => onChange(c)}
          className={cn(
            'flex h-[26px] w-[26px] items-center justify-center rounded-full transition-transform hover:scale-110 disabled:opacity-50',
            c.toLowerCase() === value.toLowerCase() &&
              'ring-2 ring-brand ring-offset-2 ring-offset-surface',
          )}
        >
          <ColorSwatch color={c} className="h-[22px] w-[22px]" />
        </button>
      ))}
      <ColorPopover
        label={label}
        value={value}
        onChange={onChange}
        swatches={all}
        disabled={disabled}
        trigger={
          <button
            type="button"
            aria-label={`More ${label.toLowerCase()} colours`}
            className={cn(
              'flex h-[26px] w-[26px] items-center justify-center rounded-full border border-dashed border-line-strong text-muted transition-colors hover:bg-subtle hover:text-fg disabled:opacity-50',
              custom && 'border-solid p-0',
            )}
          >
            {custom ? (
              <ColorSwatch color={value} className="h-[22px] w-[22px]" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
          </button>
        }
      />
    </div>
  );
}

const Line = ({ w, dash }: { w: number; dash?: string }) => (
  <svg width="22" height="12" aria-hidden>
    <line
      x1="2"
      y1="6"
      x2="20"
      y2="6"
      stroke="currentColor"
      strokeWidth={w}
      strokeDasharray={dash}
      strokeLinecap="round"
    />
  </svg>
);

/* -------------------------------------------------------------------------------------------- */
/* Panel                                                                                         */
/* -------------------------------------------------------------------------------------------- */

export interface PropertiesPanelProps {
  shapes: CanvasShape[];
  style: DrawStyle;
  canEdit: boolean;
  settings: CanvasSettings;
  onSettings: (patch: Partial<CanvasSettings>) => void;
  /** Applies to the selection, or to the defaults for new shapes when nothing is selected. */
  onChange: (patch: CanvasShapePatch, coalesce?: string) => void;
  onAlign: (mode: AlignMode) => void;
  onDistribute: (axis: 'x' | 'y') => void;
  onReorder: (mode: ReorderMode) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onToggleLock: () => void;
  onRandomizeColors?: () => void;
  onExport?: (format: 'svg' | 'png') => void;
  onShortcuts: () => void;
  onClose: () => void;
}

export function PropertiesPanel({
  shapes,
  style,
  canEdit,
  settings,
  onSettings,
  onChange,
  onAlign,
  onDistribute,
  onReorder,
  onDuplicate,
  onDelete,
  onToggleLock,
  onRandomizeColors,
  onExport,
  onShortcuts,
  onClose,
}: PropertiesPanelProps) {
  const selection = shapes.length > 0;
  const single = shapes.length === 1 ? shapes[0]! : null;
  const kinds = new Set(shapes.map((s) => s.kind));
  const any = (set: Set<CanvasShapeKind>) => !selection || shapes.some((s) => set.has(s.kind));
  const first = shapes[0];
  const v = {
    fill: first?.fill ?? style.fill,
    stroke: first?.stroke ?? style.stroke,
    strokeWidth: first?.strokeWidth ?? style.strokeWidth,
    strokeStyle: first?.strokeStyle ?? style.strokeStyle,
    opacity: first?.opacity ?? style.opacity,
    radius: first?.radius ?? style.radius,
    fontFamily: first?.fontFamily ?? style.fontFamily,
    fontSize: first?.fontSize ?? style.fontSize,
    textAlign: first?.textAlign ?? style.textAlign,
    color: first?.color ?? style.color,
  };
  const allLocked = selection && shapes.every((s) => s.locked);
  const disabled = !canEdit;
  const title = !selection ? 'Design' : single ? kindLabel(single.kind) : `${shapes.length} items`;

  return (
    <aside
      aria-label="Properties"
      className={cn(
        'pointer-events-auto absolute z-30 flex flex-col overflow-hidden rounded-2xl bg-surface shadow-float animate-panel-right',
        'right-3 top-3 max-h-[calc(100%-5.5rem)] w-[276px]',
        'max-md:inset-x-3 max-md:bottom-[4.25rem] max-md:top-auto max-md:max-h-[46%] max-md:w-auto',
      )}
    >
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-line pl-4 pr-2">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold">{title}</h2>
          {!selection ? (
            <p className="-mt-0.5 truncate text-[11px] text-faint">Style for new shapes</p>
          ) : null}
        </div>
        <IconButton label="Hide properties" size="sm" onClick={onClose}>
          <X className="h-4 w-4" />
        </IconButton>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {!canEdit ? (
          <p className="px-4 py-3 text-xs text-muted">You have view-only access to this canvas.</p>
        ) : null}

        {single ? (
          <Section title="Position">
            <div className="grid grid-cols-2 gap-2">
              <NumberField
                label="X"
                value={single.x}
                disabled={disabled}
                onCommit={(x) => onChange({ x })}
              />
              <NumberField
                label="Y"
                value={single.y}
                disabled={disabled}
                onCommit={(y) => onChange({ y })}
              />
              <NumberField
                label="W"
                value={single.width}
                min={1}
                disabled={disabled}
                onCommit={(width) => onChange({ width })}
              />
              <NumberField
                label="H"
                value={single.height}
                min={1}
                disabled={disabled}
                onCommit={(height) => onChange({ height })}
              />
              {!LINEAR.has(single.kind) || single.kind === 'draw' ? (
                <NumberField
                  label="°"
                  value={single.rotation}
                  min={-360}
                  max={360}
                  disabled={disabled}
                  onCommit={(rotation) => onChange({ rotation })}
                />
              ) : null}
            </div>
          </Section>
        ) : null}

        {shapes.length > 1 ? (
          <Section title="Align">
            <div className="flex flex-wrap items-center gap-0.5">
              {(
                [
                  ['left', 'Align left', AlignStartVertical],
                  ['center', 'Align centre', AlignCenterVertical],
                  ['right', 'Align right', AlignEndVertical],
                  ['top', 'Align top', AlignStartHorizontal],
                  ['middle', 'Align middle', AlignCenterHorizontal],
                  ['bottom', 'Align bottom', AlignEndHorizontal],
                ] as const
              ).map(([mode, label, Icon]) => (
                <IconButton
                  key={mode}
                  label={label}
                  size="sm"
                  disabled={disabled}
                  onClick={() => onAlign(mode)}
                >
                  <Icon className="h-4 w-4" />
                </IconButton>
              ))}
              <span className="mx-1 h-4 w-px bg-line" aria-hidden />
              <IconButton
                label="Distribute horizontally"
                size="sm"
                disabled={disabled || shapes.length < 3}
                onClick={() => onDistribute('x')}
              >
                <AlignHorizontalSpaceBetween className="h-4 w-4" />
              </IconButton>
              <IconButton
                label="Distribute vertically"
                size="sm"
                disabled={disabled || shapes.length < 3}
                onClick={() => onDistribute('y')}
              >
                <AlignVerticalSpaceBetween className="h-4 w-4" />
              </IconButton>
            </div>
          </Section>
        ) : null}

        {any(FILLABLE) ? (
          <Section title="Fill">
            <QuickColors
              label="Fill"
              value={v.fill}
              onChange={(fill) => onChange({ fill })}
              quick={['transparent', '#ffffff', '#ede9fe', '#dbeafe', '#d1fae5', '#fef08a']}
              all={FILL_SWATCHES}
              disabled={disabled}
            />
            {selection && onRandomizeColors ? (
              <Button
                size="sm"
                className="mt-2.5 w-full"
                disabled={disabled}
                icon={<Palette className="h-3.5 w-3.5" />}
                onClick={onRandomizeColors}
              >
                Randomize colors
              </Button>
            ) : null}
          </Section>
        ) : null}

        {any(STROKABLE) ? (
          <Section title="Stroke">
            <QuickColors
              label="Stroke"
              value={v.stroke}
              onChange={(stroke) => onChange({ stroke })}
              quick={['auto', '#7059f0', '#2563eb', '#059669', '#d97706', '#dc2626']}
              all={STROKE_SWATCHES}
              disabled={disabled}
            />
            <div className="mt-3 space-y-2">
              <Segmented<string>
                label="Stroke width"
                className="w-full"
                disabled={disabled}
                value={String(
                  STROKE_WIDTHS.reduce(
                    (best, w) =>
                      Math.abs(w.value - v.strokeWidth) < Math.abs(best - v.strokeWidth)
                        ? w.value
                        : best,
                    2,
                  ),
                )}
                onChange={(val) => onChange({ strokeWidth: Number(val) })}
                options={STROKE_WIDTHS.map((w) => ({
                  value: String(w.value),
                  label: `${w.label} stroke`,
                  content: <Line w={Math.min(5, w.value)} />,
                }))}
              />
              {any(DASHABLE) ? (
                <Segmented<CanvasStrokeStyle>
                  label="Stroke style"
                  className="w-full"
                  disabled={disabled}
                  value={v.strokeStyle}
                  onChange={(strokeStyle) => onChange({ strokeStyle })}
                  options={[
                    { value: 'solid', label: 'Solid', content: <Line w={2} /> },
                    { value: 'dashed', label: 'Dashed', content: <Line w={2} dash="5 4" /> },
                    { value: 'dotted', label: 'Dotted', content: <Line w={2.4} dash="0.1 4" /> },
                  ]}
                />
              ) : null}
            </div>
          </Section>
        ) : null}

        {any(ROUNDABLE) && !(kinds.size === 1 && kinds.has('text')) ? (
          <Section title="Corner radius">
            <SliderRow
              label="Corner radius"
              value={Math.min(v.radius, 80)}
              min={0}
              max={80}
              onChange={(radius) => onChange({ radius }, 'radius')}
              disabled={disabled}
            />
          </Section>
        ) : null}

        {any(TEXTUAL) ? (
          <Section title="Text">
            <div className="space-y-2.5">
              <Segmented<CanvasFontFamily>
                label="Font"
                className="w-full"
                disabled={disabled}
                value={v.fontFamily}
                onChange={(fontFamily) => onChange({ fontFamily })}
                options={(Object.keys(FONT_LABELS) as CanvasFontFamily[]).map((f) => ({
                  value: f,
                  label: FONT_LABELS[f],
                  content: (
                    <span style={{ fontFamily: FONT_STACKS[f] }} className="text-[13px]">
                      Aa
                    </span>
                  ),
                }))}
              />
              <SliderRow
                label="Font size"
                value={v.fontSize}
                min={8}
                max={96}
                suffix="px"
                onChange={(fontSize) => onChange({ fontSize }, 'fontSize')}
                disabled={disabled}
              />
              <div className="flex items-center gap-2">
                <Segmented<CanvasTextAlign>
                  label="Text alignment"
                  disabled={disabled}
                  value={v.textAlign}
                  onChange={(textAlign) => onChange({ textAlign })}
                  options={[
                    {
                      value: 'left',
                      label: 'Align text left',
                      content: <AlignLeft className="h-3.5 w-3.5" />,
                    },
                    {
                      value: 'center',
                      label: 'Align text centre',
                      content: <AlignCenter className="h-3.5 w-3.5" />,
                    },
                    {
                      value: 'right',
                      label: 'Align text right',
                      content: <AlignRight className="h-3.5 w-3.5" />,
                    },
                  ]}
                />
                <ColorPopover
                  label="Text colour"
                  value={v.color}
                  onChange={(color) => onChange({ color })}
                  swatches={STROKE_SWATCHES}
                  disabled={disabled}
                  trigger={
                    <button
                      type="button"
                      aria-label="Text colour"
                      className="ml-auto flex h-7 items-center gap-1.5 rounded-lg bg-subtle px-2 text-xs font-medium hover:bg-hover disabled:opacity-50"
                    >
                      <ColorSwatch color={v.color} className="h-4 w-4" />
                      Colour
                    </button>
                  }
                />
              </div>
            </div>
          </Section>
        ) : null}

        <Section title="Opacity">
          <SliderRow
            label="Opacity"
            value={v.opacity}
            min={0}
            max={100}
            suffix="%"
            onChange={(opacity) => onChange({ opacity }, 'opacity')}
            disabled={disabled}
          />
        </Section>

        {selection ? (
          <Section title="Arrange">
            <div className="flex items-center gap-0.5">
              <IconButton
                label="Bring to front"
                shortcut="⇧⌘]"
                size="sm"
                disabled={disabled}
                onClick={() => onReorder('front')}
              >
                <ChevronsUp className="h-4 w-4" />
              </IconButton>
              <IconButton
                label="Bring forward"
                shortcut="⌘]"
                size="sm"
                disabled={disabled}
                onClick={() => onReorder('forward')}
              >
                <ChevronUp className="h-4 w-4" />
              </IconButton>
              <IconButton
                label="Send backward"
                shortcut="⌘["
                size="sm"
                disabled={disabled}
                onClick={() => onReorder('backward')}
              >
                <ChevronDown className="h-4 w-4" />
              </IconButton>
              <IconButton
                label="Send to back"
                shortcut="⇧⌘["
                size="sm"
                disabled={disabled}
                onClick={() => onReorder('back')}
              >
                <ChevronsDown className="h-4 w-4" />
              </IconButton>
              <span className="mx-1 h-4 w-px bg-line" aria-hidden />
              <IconButton
                label="Duplicate"
                shortcut="⌘D"
                size="sm"
                disabled={disabled}
                onClick={onDuplicate}
              >
                <Copy className="h-4 w-4" />
              </IconButton>
              <IconButton
                label={allLocked ? 'Unlock' : 'Lock'}
                shortcut="⇧⌘L"
                size="sm"
                active={allLocked}
                disabled={disabled}
                onClick={onToggleLock}
              >
                {allLocked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
              </IconButton>
              <IconButton
                label="Delete"
                shortcut="⌫"
                size="sm"
                tone="danger"
                disabled={disabled}
                onClick={onDelete}
              >
                <Trash2 className="h-4 w-4" />
              </IconButton>
            </div>
          </Section>
        ) : (
          <Section title="Canvas">
            <div className="space-y-3">
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-muted">Board style</div>
                <Segmented<BoardMode>
                  label="Board style"
                  className="w-full"
                  value={settings.boardMode}
                  onChange={(boardMode) => onSettings({ boardMode })}
                  options={[
                    { value: 'clean', label: 'Clean', content: 'Clean' },
                    { value: 'sketch', label: 'Sketch', content: 'Sketch' },
                    { value: 'chalkboard', label: 'Chalkboard', content: 'Chalk' },
                  ]}
                />
              </div>
              {(
                [
                  ['grid', 'Show dot grid'],
                  ['snap', `Snap to grid (${GRID_SIZE / 2}px)`],
                  ['guides', 'Smart guides'],
                  ['monochrome', 'Black & white mode'],
                  ['randomColors', 'Random colors'],
                  ['scrollZoom', 'Scroll wheel zooms'],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="flex items-center justify-between gap-3 text-[13px]">
                  <span>{label}</span>
                  <Switch
                    label={label}
                    checked={settings[key]}
                    onCheckedChange={(checked) => onSettings({ [key]: checked })}
                  />
                </div>
              ))}
              {onExport ? (
                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  <Button
                    size="sm"
                    icon={<Download className="h-3.5 w-3.5" />}
                    onClick={() => onExport('svg')}
                  >
                    Export SVG
                  </Button>
                  <Button
                    size="sm"
                    icon={<Download className="h-3.5 w-3.5" />}
                    onClick={() => onExport('png')}
                  >
                    Export PNG
                  </Button>
                </div>
              ) : null}
              <Button
                size="sm"
                className="w-full"
                icon={<Keyboard className="h-3.5 w-3.5" />}
                onClick={onShortcuts}
              >
                Keyboard shortcuts
              </Button>
            </div>
          </Section>
        )}
      </div>
    </aside>
  );
}
