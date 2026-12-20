'use client';

import { FileText, LayoutGrid, Plus, Users } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState, type FormEvent } from 'react';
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

const PALETTE = ['#ddd6fe', '#bfdbfe', '#a7f3d0', '#fde68a', '#fbcfe8', '#fed7aa'];

function CanvasArt({ id }: { id: string }) {
  const h = hash(id);
  // `>>>` keeps the hash unsigned so indexes are never negative.
  const c = (n: number) => PALETTE[(h >>> n) % PALETTE.length]!;
  const x = (n: number, range: number) => 12 + ((h >>> n) % range);
  return (
    <div
      aria-hidden
      className="relative h-full w-full overflow-hidden bg-canvas"
      style={{
        backgroundImage:
          'radial-gradient(circle at center, rgb(var(--dot)) 1px, transparent 1.7px)',
        backgroundSize: '16px 16px',
      }}
    >
      <svg viewBox="0 0 200 112" className="absolute inset-0 h-full w-full">
        <rect
          x={x(1, 30)}
          y={x(3, 18)}
          width="64"
          height="40"
          rx="8"
          fill={c(2)}
          stroke="rgb(var(--fg))"
          strokeOpacity="0.75"
          strokeWidth="1.6"
        />
        <circle
          cx={118 + (h % 30)}
          cy={36 + ((h >>> 5) % 20)}
          r="20"
          fill={c(4)}
          stroke="rgb(var(--fg))"
          strokeOpacity="0.75"
          strokeWidth="1.6"
        />
        <path
          d={`M ${x(1, 30) + 64} ${x(3, 18) + 20} L ${98 + (h % 30)} ${42 + ((h >>> 5) % 20)}`}
          stroke="rgb(var(--fg))"
          strokeOpacity="0.6"
          strokeWidth="1.6"
          fill="none"
          strokeLinecap="round"
        />
        <rect
          x={40 + ((h >>> 7) % 40)}
          y="74"
          width="52"
          height="26"
          rx="6"
          fill={c(6)}
          stroke="rgb(var(--fg))"
          strokeOpacity="0.75"
          strokeWidth="1.6"
        />
      </svg>
    </div>
  );
}

function DocArt({ id }: { id: string }) {
  const h = hash(id);
  const widths = [78, 92, 64, 86, 52].map((w, i) => `${Math.max(40, w - ((h >>> (i * 2)) % 18))}%`);
  return (
    <div aria-hidden className="flex h-full w-full flex-col bg-surface px-5 pt-5">
      <div className="mb-3 h-2.5 w-2/5 rounded-full bg-brand/30" />
      <div className="space-y-2">
        {widths.map((w, i) => (
          <div key={i} className="h-1.5 rounded-full bg-line-strong/70" style={{ width: w }} />
        ))}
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
      className="group flex animate-slide-up flex-col overflow-hidden rounded-2xl bg-surface shadow-card ring-1 ring-line transition-all duration-200 hover:-translate-y-0.5 hover:shadow-pop hover:ring-brand/40"
    >
      <div className="h-32 overflow-hidden border-b border-line">
        <div className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]">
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

export default function HomePage() {
  const { user } = useAuth();
  const { activeWorkspace, documents, documentsLoading, sharedDocuments, createDocument } =
    useWorkspace();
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

  const visible = useMemo(() => {
    const filtered = documents.filter((d) => filter === 'all' || d.type === filter);
    return [...filtered].sort((a, b) =>
      sort === 'name'
        ? a.title.localeCompare(b.title)
        : new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  }, [documents, filter, sort]);
  const visibleShared = useMemo(() => {
    const filtered = sharedDocuments.filter((d) => filter === 'all' || d.type === filter);
    return [...filtered].sort((a, b) =>
      sort === 'name'
        ? a.title.localeCompare(b.title)
        : new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  }, [sharedDocuments, filter, sort]);

  const firstName = user?.name.split(' ')[0] ?? '';

  return (
    <div className="mx-auto w-full max-w-6xl animate-fade-in px-4 py-8 sm:px-8 sm:py-12">
      <header className="mb-8">
        <span className="inline-flex items-center gap-2 rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand-ink">
          <span className="h-1.5 w-1.5 rounded-full bg-brand" />
          {activeWorkspace?.name ?? 'Workspace'}
        </span>
        <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
          {firstName ? `Welcome back, ${firstName}` : 'Your documents'}
        </h1>
        <p className="mt-2 text-[15px] text-muted">
          Pick up where you left off, or start something new.
        </p>
      </header>

      <form
        onSubmit={(e) => void create('doc', e)}
        className="mb-12 flex flex-col gap-3 rounded-3xl bg-surface p-3 shadow-lift ring-1 ring-line sm:flex-row sm:items-center sm:pl-5"
      >
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          placeholder="Give your new document or canvas a name…"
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

      <section aria-labelledby="recent-heading">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h2 id="recent-heading" className="text-lg font-semibold tracking-tight">
            In this workspace
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented<Filter>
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
              documents.length === 0
                ? 'No documents yet'
                : `No ${filter === 'canvas' ? 'canvases' : 'documents'} here`
            }
            description="Create your first document or canvas above to start collaborating."
          />
        )}
      </section>

      {visibleShared.length > 0 ? (
        <section aria-labelledby="shared-heading" className="mt-14">
          <h2
            id="shared-heading"
            className="mb-5 flex items-center gap-2 text-lg font-semibold tracking-tight"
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
