'use client';

import {
  FileText,
  LayoutGrid,
  Plus,
  Sparkles,
  Users,
  FileUp,
  MessageSquare,
  Settings,
} from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { Badge, Button, EmptyState, Input, Segmented } from '@/components/ui';
import { useWorkspace } from '@/components/WorkspaceProvider';
import type { ApiDocument } from '@/lib/api';
import { timeAgo } from '@/lib/cn';

type Filter = 'all' | 'doc' | 'canvas';
type SortKey = 'recent' | 'name';

/** Small deterministic hash so each card's preview art is stable but varied. */
function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const CANVAS_THEMES = [
  { fill: '#e0e7ff', stroke: '#8b5cf6', bar: '#a78bfa' },
  { fill: '#dbeafe', stroke: '#3b82f6', bar: '#60a5fa' },
  { fill: '#d1fae5', stroke: '#10b981', bar: '#34d399' },
  { fill: '#fef3c7', stroke: '#f59e0b', bar: '#fbbf24' },
  { fill: '#fce7f3', stroke: '#ec4899', bar: '#f472b6' },
] as const;

function CanvasArt({ id }: { id: string }) {
  const h = hash(id);
  const t1 = CANVAS_THEMES[h % CANVAS_THEMES.length]!;
  const t2 = CANVAS_THEMES[(h + 2) % CANVAS_THEMES.length]!;
  const t3 = CANVAS_THEMES[(h + 3) % CANVAS_THEMES.length]!;
  const layout = h % 2;

  return (
    <div
      aria-hidden
      className="relative h-full w-full overflow-hidden bg-surface"
      style={{
        backgroundImage:
          'radial-gradient(circle at center, rgb(var(--dot) / 0.7) 0.9px, transparent 1.4px)',
        backgroundSize: '14px 14px',
      }}
    >
      <svg viewBox="0 0 240 128" className="absolute inset-0 h-full w-full">
        <defs>
          <marker
            id={`arrow-${id.slice(0, 6)}`}
            viewBox="0 0 8 8"
            refX="6"
            refY="4"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path
              d="M 1 1.5 L 6 4 L 1 6.5"
              fill="none"
              stroke="rgb(var(--muted))"
              strokeOpacity="0.65"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </marker>
        </defs>

        {/* Smooth connector curves */}
        {layout === 0 ? (
          <>
            <path
              d="M 96 46 C 122 46, 118 46, 140 46"
              fill="none"
              stroke="rgb(var(--muted))"
              strokeOpacity="0.5"
              strokeWidth="1.4"
              strokeLinecap="round"
              markerEnd={`url(#arrow-${id.slice(0, 6)})`}
            />
            <path
              d="M 60 66 C 60 88, 72 90, 92 90"
              fill="none"
              stroke="rgb(var(--muted))"
              strokeOpacity="0.45"
              strokeWidth="1.3"
              strokeDasharray="3 3"
              strokeLinecap="round"
            />
          </>
        ) : (
          <>
            <path
              d="M 98 48 C 120 48, 120 72, 142 72"
              fill="none"
              stroke="rgb(var(--muted))"
              strokeOpacity="0.5"
              strokeWidth="1.4"
              strokeLinecap="round"
              markerEnd={`url(#arrow-${id.slice(0, 6)})`}
            />
            <path
              d="M 176 50 C 176 34, 152 34, 134 34"
              fill="none"
              stroke="rgb(var(--muted))"
              strokeOpacity="0.4"
              strokeWidth="1.2"
              strokeDasharray="3 3"
              strokeLinecap="round"
            />
          </>
        )}

        {/* Primary card node with selection outline + corner handles */}
        <g transform={layout === 0 ? 'translate(24, 24)' : 'translate(24, 28)'}>
          <rect
            x="0"
            y="0"
            width="72"
            height="42"
            rx="9"
            fill={t1.fill}
            fillOpacity="0.85"
            stroke={t1.stroke}
            strokeOpacity="0.55"
            strokeWidth="1.25"
          />
          <rect x="10" y="12" width="32" height="5" rx="2.5" fill={t1.bar} fillOpacity="0.9" />
          <rect x="10" y="22" width="48" height="3.5" rx="1.75" fill="#1e293b" fillOpacity="0.16" />
          <rect x="10" y="29" width="38" height="3.5" rx="1.75" fill="#1e293b" fillOpacity="0.12" />
          {/* Subtle Figma/Excalidraw selection handles */}
          <rect
            x="-3"
            y="-3"
            width="78"
            height="48"
            rx="11"
            fill="none"
            stroke="rgb(var(--brand))"
            strokeOpacity="0.45"
            strokeWidth="1"
          />
          {[
            [-5, -5],
            [71, -5],
            [-5, 41],
            [71, 41],
          ].map(([cx, cy], idx) => (
            <rect
              key={idx}
              x={cx}
              y={cy}
              width="4"
              height="4"
              rx="1"
              fill="rgb(var(--surface))"
              stroke="rgb(var(--brand))"
              strokeWidth="1"
            />
          ))}
        </g>

        {/* Secondary node */}
        <g transform={layout === 0 ? 'translate(142, 22)' : 'translate(144, 52)'}>
          <rect
            x="0"
            y="0"
            width="68"
            height="44"
            rx="22"
            fill={t2.fill}
            fillOpacity="0.88"
            stroke={t2.stroke}
            strokeOpacity="0.55"
            strokeWidth="1.25"
          />
          <rect x="16" y="16" width="36" height="4.5" rx="2.25" fill={t2.bar} fillOpacity="0.85" />
          <rect
            x="20"
            y="24.5"
            width="28"
            height="3.5"
            rx="1.75"
            fill="#1e293b"
            fillOpacity="0.15"
          />
        </g>

        {/* Small sticky note accent */}
        <g
          transform={layout === 0 ? 'translate(94, 72) rotate(-2)' : 'translate(58, 84) rotate(2)'}
        >
          <rect
            x="0"
            y="0"
            width="62"
            height="32"
            rx="5"
            fill={t3.fill}
            fillOpacity="0.92"
            stroke={t3.stroke}
            strokeOpacity="0.45"
            strokeWidth="1"
          />
          <rect x="8" y="9" width="26" height="3.5" rx="1.75" fill={t3.bar} fillOpacity="0.85" />
          <rect x="8" y="16.5" width="42" height="3" rx="1.5" fill="#1e293b" fillOpacity="0.14" />
          <rect x="8" y="22.5" width="30" height="3" rx="1.5" fill="#1e293b" fillOpacity="0.1" />
        </g>

        {/* Tiny floating collaborator cursor */}
        <g transform={layout === 0 ? 'translate(190, 76)' : 'translate(132, 24)'} opacity="0.85">
          <path
            d="M 0 0 L 0 11 L 3 8.2 L 5.2 12.2 L 7 11.2 L 4.8 7.4 L 8.5 7.4 Z"
            fill="rgb(var(--brand))"
            stroke="rgb(var(--surface))"
            strokeWidth="1"
            strokeLinejoin="round"
          />
        </g>
      </svg>
    </div>
  );
}

function DocArt({ id }: { id: string }) {
  const h = hash(id);
  const widths = [78, 92, 64, 86, 52].map((w, i) => `${Math.max(40, w - ((h >>> (i * 2)) % 18))}%`);
  return (
    <div aria-hidden className="h-full w-full bg-brand-soft px-7 pt-6">
      <div className="h-full rounded-t-xl bg-surface px-5 pt-5 shadow-lift">
        <div className="mb-3 h-2.5 w-2/5 rounded-full bg-brand/30" />
        <div className="space-y-2">
          {widths.map((w, i) => (
            <div key={i} className="h-1.5 rounded-full bg-line-strong/70" style={{ width: w }} />
          ))}
        </div>
      </div>
    </div>
  );
}

function DocCard({ doc, index = 0 }: { doc: ApiDocument; index?: number }) {
  const isCanvas = doc.type === 'canvas';
  const Icon = isCanvas ? LayoutGrid : FileText;
  return (
    <Link
      href={`/d/${doc.id}`}
      style={{
        animationDelay: `${Math.min(index, 7) * 35}ms`,
        animationFillMode: 'both',
      }}
      className="group flex flex-col overflow-hidden rounded-3xl border border-line/80 bg-surface shadow-card transition-colors hover:border-brand-line hover:shadow-float focus-visible:outline-none"
    >
      <div className="h-40 overflow-hidden border-b border-line/80">
        <div className="h-full w-full">
          {isCanvas ? <CanvasArt id={doc.id} /> : <DocArt id={doc.id} />}
        </div>
      </div>
      <div className="flex items-start gap-3 p-3.5">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-subtle text-muted transition-colors group-hover:bg-brand-soft group-hover:text-brand-ink">
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold group-hover:text-brand-ink">
            {doc.title}
          </div>
          <div className="mt-1 flex items-center gap-2 text-xs text-muted">
            <time dateTime={doc.updatedAt}>{timeAgo(doc.updatedAt)}</time>
            <Badge tone={doc.role === 'owner' ? 'brand' : 'neutral'} className="ml-auto">
              {doc.role ?? 'viewer'}
            </Badge>
          </div>
        </div>
      </div>
    </Link>
  );
}

function CardGridSkeleton() {
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-52 animate-pulse rounded-2xl bg-subtle" />
      ))}
    </div>
  );
}

const GRID = 'grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';

const QUICK_ACTIONS = [
  {
    href: '/ask',
    icon: MessageSquare,
    title: 'Ask CollabDocs AI',
    text: 'Find answers in your documents',
  },
  {
    href: '/import',
    icon: FileUp,
    title: 'Import a PDF',
    text: 'Turn it into an editable document',
  },
  { href: '/settings', icon: Settings, title: 'Your account', text: 'Profile and password' },
];

function selectDocs(docs: ApiDocument[], filter: Filter, sort: SortKey, query: string) {
  const q = query.trim().toLocaleLowerCase();
  return docs
    .filter((d) => filter === 'all' || d.type === filter)
    .filter((d) => d.title.toLocaleLowerCase().includes(q))
    .sort((a, b) =>
      sort === 'name'
        ? a.title.localeCompare(b.title)
        : new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
}

export default function HomePage() {
  const { user } = useAuth();
  const {
    activeWorkspace,
    documents,
    documentsLoading,
    sharedDocuments,
    createDocument,
    documentsError,
    retryDocuments,
  } = useWorkspace();
  const [title, setTitle] = useState('');
  const [creating, setCreating] = useState<'doc' | 'canvas' | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<SortKey>('recent');

  async function create(type: 'doc' | 'canvas', e?: FormEvent) {
    e?.preventDefault();
    setCreating(type);
    try {
      await createDocument({
        title: title.trim() || (type === 'canvas' ? 'Untitled canvas' : 'Untitled document'),
        type,
      });
      setTitle('');
    } catch {
      // toast already shown by the provider
    } finally {
      setCreating(null);
    }
  }

  const [query, setQuery] = useState('');
  // Keeps typing responsive with a long list.
  const deferredQuery = useDeferredValue(query);
  const visible = useMemo(
    () => selectDocs(documents, filter, sort, deferredQuery),
    [documents, filter, sort, deferredQuery],
  );
  const visibleShared = useMemo(
    () => selectDocs(sharedDocuments, filter, sort, deferredQuery),
    [sharedDocuments, filter, sort, deferredQuery],
  );

  const firstName = user?.name.split(' ')[0] ?? '';

  return (
    <div className="mx-auto w-full max-w-7xl animate-fade-in px-4 py-6 sm:px-8 sm:py-10">
      <div className="dot-grid relative isolate overflow-hidden rounded-3xl border border-brand-line/60 bg-surface p-5 shadow-float sm:p-10">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -top-24 -z-10 h-72 w-72 rounded-full bg-brand/10 blur-3xl"
        />
        <p className="inline-flex items-center gap-2 rounded-full border border-brand-line/70 bg-brand-soft/70 px-3 py-1 text-sm font-semibold text-brand-ink">
          <Sparkles className="h-4 w-4" aria-hidden />
          {activeWorkspace?.name ?? 'Workspace'}
        </p>
        <h1 className="mt-4 break-words text-3xl font-extrabold tracking-[-0.04em] sm:text-5xl">
          {firstName ? `Welcome back, ${firstName}` : 'Your documents'}
        </h1>
        <p className="mt-3 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
          Pick up where you left off, or start something new.
        </p>
        <form
          onSubmit={(e) => void create('doc', e)}
          className="mt-7 flex flex-col gap-3 rounded-2xl border border-line-strong/80 bg-surface/90 p-2.5 text-fg shadow-lift backdrop-blur sm:flex-row sm:items-center sm:pl-5"
        >
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            placeholder="Name your new item…"
            aria-label="New document title"
            className="h-11 border-transparent bg-transparent px-0 text-base shadow-none hover:border-transparent focus:border-transparent focus:shadow-none"
          />
          <div className="flex shrink-0 gap-2">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              icon={<Plus className="h-4 w-4" />}
              disabled={!activeWorkspace || creating !== null}
              loading={creating === 'doc'}
            >
              Document
            </Button>
            <Button
              size="lg"
              icon={<LayoutGrid className="h-4 w-4" />}
              disabled={!activeWorkspace || creating !== null}
              loading={creating === 'canvas'}
              onClick={() => void create('canvas')}
            >
              Canvas
            </Button>
          </div>
        </form>
      </div>

      <dl className="my-6 grid grid-cols-3 gap-2 sm:my-8 sm:gap-4">
        {[
          {
            label: 'Documents',
            count: documents.filter((d) => d.type === 'doc').length,
            icon: FileText,
          },
          {
            label: 'Canvases',
            count: documents.filter((d) => d.type === 'canvas').length,
            icon: LayoutGrid,
          },
          { label: 'Shared with me', count: sharedDocuments.length, icon: Users },
        ].map(({ label, count, icon: Icon }, index) => (
          <div
            key={label}
            style={{ animationDelay: `${index * 55}ms`, animationFillMode: 'both' }}
            className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4 rounded-2xl border border-line/80 bg-surface/90 p-4 shadow-card transition-colors hover:border-brand-line hover:shadow-lift sm:p-5 max-sm:p-3"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
              <Icon className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <dt className="text-xs font-medium text-muted sm:text-sm">{label}</dt>
              <dd className="mt-0.5 text-2xl font-bold tracking-tight text-fg">
                {documentsLoading ? '–' : count}
              </dd>
            </div>
          </div>
        ))}
      </dl>

      <nav aria-label="Quick actions" className="mb-10 mt-6 grid gap-4 sm:grid-cols-3">
        {QUICK_ACTIONS.map(({ href, icon: Icon, title, text }) => (
          <Link
            key={href}
            href={href}
            className="lift group flex items-start gap-3.5 rounded-2xl border border-line bg-surface p-4 shadow-card"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-ink transition group-hover:bg-brand group-hover:text-brand-fg">
              <Icon className="h-5 w-5" aria-hidden />
            </span>
            <span>
              <span className="block font-bold">{title}</span>
              <span className="block text-sm text-muted">{text}</span>
            </span>
          </Link>
        ))}
      </nav>

      <section aria-labelledby="recent-heading">
        <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="recent-heading" className="text-2xl font-bold tracking-tight">
              In this workspace
            </h2>
            <p className="mt-1 text-sm text-muted">Your team's latest documents and canvases.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
              placeholder="Filter by title"
              aria-label="Filter documents by title"
              className="w-full sm:w-56"
            />
            <Segmented<Filter>
              className="inline-grid h-10 w-full auto-cols-fr grid-flow-col sm:w-auto [&>button]:h-full"
              label="Filter by type"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'All', content: 'All' },
                { value: 'doc', label: 'Documents', content: 'Documents' },
                { value: 'canvas', label: 'Canvases', content: 'Canvases' },
              ]}
            />
            <Segmented<SortKey>
              className="inline-grid h-10 w-full auto-cols-fr grid-flow-col sm:w-auto [&>button]:h-full"
              label="Sort documents"
              value={sort}
              onChange={setSort}
              options={[
                { value: 'recent', label: 'Recent', content: 'Recent' },
                { value: 'name', label: 'Name', content: 'Name' },
              ]}
            />
          </div>
        </div>
        {documentsLoading ? (
          <CardGridSkeleton />
        ) : documentsError ? (
          <div role="alert">
            <EmptyState
              icon={<FileText className="h-6 w-6" />}
              title="Couldn’t load your documents"
              description="Check your connection and try again. Nothing has been deleted."
            />
            <div className="mt-4 flex justify-center">
              <Button onClick={retryDocuments}>Try again</Button>
            </div>
          </div>
        ) : visible.length > 0 ? (
          <div className={GRID}>
            {visible.map((doc, i) => (
              <DocCard key={doc.id} doc={doc} index={i} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={
              filter === 'canvas' ? (
                <LayoutGrid className="h-6 w-6" />
              ) : (
                <FileText className="h-6 w-6" />
              )
            }
            title={
              query
                ? 'No matching titles'
                : documents.length === 0
                  ? 'No documents yet'
                  : `No ${filter === 'canvas' ? 'canvases' : 'documents'} here`
            }
            description={
              query
                ? 'Try another word, or press Ctrl K to search inside documents.'
                : 'Create your first document or canvas above to start collaborating.'
            }
          />
        )}
      </section>

      {visibleShared.length > 0 ? (
        <section aria-labelledby="shared-heading" className="mt-14">
          <h2
            id="shared-heading"
            className="mb-5 flex items-center gap-2 text-2xl font-bold tracking-tight"
          >
            <Users className="h-5 w-5 text-muted" /> Shared with me
          </h2>
          <div className={GRID}>
            {visibleShared.map((doc, i) => (
              <DocCard key={doc.id} doc={doc} index={i} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
