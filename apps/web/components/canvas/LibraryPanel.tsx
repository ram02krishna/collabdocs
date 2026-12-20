'use client';

import { ImagePlus, Layers, LayoutTemplate, Search, Shapes, X } from 'lucide-react';
import { useContext, useMemo, useState, type DragEvent } from 'react';
import { CanvasDoc, type CanvasShape } from '@collabdocs/crdt';
import { generateNKeysBetween } from '@collabdocs/crdt';
import { cn } from '@/lib/cn';
import { unionRects } from '@/lib/canvas/geometry';
import {
  ASSET_CATEGORIES,
  ASSETS,
  DND_ASSET,
  DND_TEMPLATE,
  TEMPLATES,
  type AssetCategory,
  type LibrarySpec,
} from '@/lib/canvas/library';
import { Button, IconButton, Tip } from '../ui';
import { LayersPanel } from './LayersPanel';
import { RenderEnvContext, ShapeView, StageDefs } from './ShapeView';

export type LeftTab = 'elements' | 'templates' | 'layers';

const TABS: Array<{ id: LeftTab; label: string; Icon: typeof Layers }> = [
  { id: 'elements', label: 'Elements', Icon: Shapes },
  { id: 'templates', label: 'Templates', Icon: LayoutTemplate },
  { id: 'layers', label: 'Layers', Icon: Layers },
];

/* -------------------------------------------------------------------------------------------- */
/* Previews                                                                                      */
/* -------------------------------------------------------------------------------------------- */

const previewCache = new Map<string, { shapes: CanvasShape[]; box: string }>();

function buildPreview(key: string, specs: LibrarySpec[]): { shapes: CanvasShape[]; box: string } {
  const hit = previewCache.get(key);
  if (hit) return hit;
  const doc = new CanvasDoc('preview');
  const zs = generateNKeysBetween(null, null, specs.length);
  specs.forEach((spec, i) => doc.createShape({ ...spec, id: `p${i}`, zIndex: zs[i]! }));
  const bounds = unionRects(
    specs.map((s) => ({ x: s.x, y: s.y, width: s.width, height: s.height })),
  );
  const pad = 8;
  const b = bounds ?? { x: 0, y: 0, width: 10, height: 10 };
  const result = {
    shapes: doc.getShapes(),
    box: `${b.x - pad} ${b.y - pad} ${b.width + pad * 2} ${b.height + pad * 2}`,
  };
  previewCache.set(key, result);
  return result;
}

function Preview({
  cacheKey,
  specs,
  className,
}: {
  cacheKey: string;
  specs: LibrarySpec[];
  className?: string;
}) {
  const env = useContext(RenderEnvContext);
  const { shapes, box } = useMemo(() => buildPreview(cacheKey, specs), [cacheKey, specs]);
  return (
    <RenderEnvContext.Provider value={{ ...env, docId: '' }}>
      <svg viewBox={box} className={cn('pointer-events-none h-full w-full', className)} aria-hidden>
        <StageDefs />
        {shapes.map((s) => (
          <ShapeView key={s.id} shape={s} />
        ))}
      </svg>
    </RenderEnvContext.Provider>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Rail                                                                                          */
/* -------------------------------------------------------------------------------------------- */

export function LeftRail({
  tab,
  onTab,
  canEdit,
  onUploadImage,
}: {
  tab: LeftTab | null;
  onTab: (tab: LeftTab | null) => void;
  canEdit: boolean;
  onUploadImage: () => void;
}) {
  return (
    <nav
      aria-label="Library"
      className="pointer-events-auto absolute left-3 top-3 z-30 flex flex-col items-center gap-0.5 rounded-2xl bg-surface/95 p-1 shadow-float backdrop-blur animate-slide-up"
    >
      {TABS.map(({ id, label, Icon }) => (
        <IconButton
          key={id}
          label={label}
          size="lg"
          tooltipSide="right"
          active={tab === id}
          aria-expanded={tab === id}
          onClick={() => onTab(tab === id ? null : id)}
          className="h-9 w-9 rounded-xl"
        >
          <Icon className="h-[18px] w-[18px]" />
        </IconButton>
      ))}
      <span className="my-0.5 h-px w-5 bg-line" aria-hidden />
      <IconButton
        label="Upload image"
        size="lg"
        tooltipSide="right"
        disabled={!canEdit}
        onClick={onUploadImage}
        className="h-9 w-9 rounded-xl"
      >
        <ImagePlus className="h-[18px] w-[18px]" />
      </IconButton>
    </nav>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Flyout                                                                                        */
/* -------------------------------------------------------------------------------------------- */

export interface LibraryPanelProps {
  tab: LeftTab;
  onClose: () => void;
  canEdit: boolean;
  shapes: CanvasShape[];
  selectedIds: string[];
  onInsertAsset: (id: string) => void;
  onInsertTemplate: (id: string) => void;
  onUploadImage: () => void;
  onSelectLayer: (id: string, additive: boolean) => void;
  onRenameLayer: (id: string, name: string) => void;
  onToggleLockLayer: (id: string) => void;
  onMoveLayer: (id: string, index: number) => void;
  onHoverLayer: (id: string | null) => void;
}

export function LibraryPanel(props: LibraryPanelProps) {
  const { tab, onClose, canEdit } = props;
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<AssetCategory>('shapes');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ASSETS.filter((a) => a.category === category);
    return ASSETS.filter((a) => a.label.toLowerCase().includes(q) || a.category.includes(q));
  }, [query, category]);

  function dragStart(e: DragEvent, mime: string, id: string) {
    if (!canEdit) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData(mime, id);
    e.dataTransfer.effectAllowed = 'copy';
  }

  const title = TABS.find((t) => t.id === tab)!.label;
  const iconsView = !query.trim() && category === 'icons';

  return (
    <section
      aria-label={title}
      className={cn(
        'pointer-events-auto absolute z-20 flex flex-col overflow-hidden rounded-2xl bg-surface shadow-float animate-panel-left',
        'bottom-16 left-[4.25rem] top-3 w-[300px]',
        'max-md:inset-x-3 max-md:bottom-[4.25rem] max-md:left-3 max-md:top-auto max-md:h-[52%] max-md:w-auto',
      )}
    >
      <header className="flex h-12 shrink-0 items-center justify-between pl-4 pr-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        <IconButton label={`Close ${title.toLowerCase()}`} size="sm" onClick={onClose}>
          <X className="h-4 w-4" />
        </IconButton>
      </header>

      {tab === 'elements' ? (
        <>
          <div className="space-y-2.5 px-3 pb-2">
            <label className="flex h-9 items-center gap-2 rounded-[10px] bg-subtle px-2.5 focus-within:bg-surface focus-within:shadow-[0_0_0_1.5px_rgb(var(--brand))]">
              <Search className="h-4 w-4 shrink-0 text-faint" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder="Search elements"
                aria-label="Search elements"
                className="min-w-0 flex-1 bg-transparent text-sm placeholder:text-faint focus:outline-none"
              />
            </label>
            {!query.trim() ? (
              <div
                role="tablist"
                aria-label="Element categories"
                className="flex flex-wrap gap-1.5"
              >
                {ASSET_CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="tab"
                    aria-selected={category === c.id}
                    onClick={() => setCategory(c.id)}
                    className={cn(
                      'h-7 shrink-0 rounded-full px-3 text-xs font-semibold transition-colors',
                      category === c.id
                        ? 'bg-fg text-bg'
                        : 'bg-subtle text-muted hover:bg-hover hover:text-fg',
                    )}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
            {!query.trim() && category === 'shapes' ? (
              <Button
                size="sm"
                className="mb-3 w-full"
                disabled={!canEdit}
                icon={<ImagePlus className="h-3.5 w-3.5" />}
                onClick={props.onUploadImage}
              >
                Upload an image
              </Button>
            ) : null}
            {filtered.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted">No elements match “{query}”.</p>
            ) : (
              <ul className={cn('grid gap-2', iconsView ? 'grid-cols-4' : 'grid-cols-3')}>
                {filtered.map((asset) => (
                  <li key={asset.id}>
                    <Tip label={asset.label} side="top">
                      <button
                        type="button"
                        draggable={canEdit}
                        disabled={!canEdit}
                        aria-label={`Add ${asset.label}`}
                        onDragStart={(e) => dragStart(e, DND_ASSET, asset.id)}
                        onClick={() => props.onInsertAsset(asset.id)}
                        className={cn(
                          'group flex w-full cursor-grab flex-col items-center rounded-xl bg-subtle p-2 transition-all hover:bg-brand-soft hover:shadow-card active:cursor-grabbing active:scale-95 disabled:cursor-not-allowed disabled:opacity-50',
                          iconsView ? 'aspect-square justify-center' : 'gap-1.5',
                        )}
                      >
                        <span className={cn('block', iconsView ? 'h-7 w-7' : 'h-12 w-full')}>
                          <Preview cacheKey={asset.id} specs={asset.make()} />
                        </span>
                        {!iconsView ? (
                          <span className="w-full truncate text-center text-[11px] font-medium text-muted group-hover:text-brand-ink">
                            {asset.label}
                          </span>
                        ) : null}
                      </button>
                    </Tip>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : null}

      {tab === 'templates' ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          <ul className="space-y-3">
            {TEMPLATES.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  draggable={canEdit}
                  disabled={!canEdit}
                  onDragStart={(e) => dragStart(e, DND_TEMPLATE, t.id)}
                  onClick={() => props.onInsertTemplate(t.id)}
                  aria-label={`Insert template ${t.label}`}
                  className="group w-full cursor-grab overflow-hidden rounded-2xl bg-subtle text-left transition-all hover:bg-brand-soft hover:shadow-lift active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="block h-28 w-full p-3">
                    <Preview cacheKey={`tpl-${t.id}`} specs={t.make()} />
                  </span>
                  <span className="block border-t border-line/70 px-3 py-2.5">
                    <span className="block text-[13px] font-semibold group-hover:text-brand-ink">
                      {t.label}
                    </span>
                    <span className="block truncate text-xs text-muted">{t.description}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {tab === 'layers' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <LayersPanel
            shapes={props.shapes}
            selectedIds={props.selectedIds}
            canEdit={canEdit}
            onSelect={props.onSelectLayer}
            onRename={props.onRenameLayer}
            onToggleLock={props.onToggleLockLayer}
            onMove={props.onMoveLayer}
            onHover={props.onHoverLayer}
          />
        </div>
      ) : null}
    </section>
  );
}
