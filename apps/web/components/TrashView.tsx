'use client';

import { ArrowLeft, FileText, LayoutGrid, RotateCcw, Search, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { ApiDocument } from '@/lib/api';
import { cn, timeAgo } from '@/lib/cn';
import { Badge, Button, IconButton, Input, Modal } from './ui';
import { useWorkspace } from './WorkspaceProvider';

type FilterType = 'all' | 'doc' | 'canvas';

export function TrashView() {
  const { activeWorkspace, trashedDocuments, restoreDocument, permanentDeleteDocument } =
    useWorkspace();
  const [filter, setFilter] = useState<FilterType>('all');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [emptying, setEmptying] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ApiDocument | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);

  const counts = useMemo(() => {
    let docs = 0;
    let canvases = 0;
    for (const d of trashedDocuments) {
      if (d.type === 'canvas') canvases += 1;
      else docs += 1;
    }
    return { all: trashedDocuments.length, doc: docs, canvas: canvases };
  }, [trashedDocuments]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return trashedDocuments.filter((doc) => {
      if (filter !== 'all' && doc.type !== filter) return false;
      if (q && !doc.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [trashedDocuments, filter, query]);

  async function runRestore(doc: ApiDocument) {
    setBusyId(doc.id);
    try {
      await restoreDocument(doc);
    } catch {
      // toast surfaced by provider
    } finally {
      setBusyId(null);
    }
  }

  async function runPermanentDelete(doc: ApiDocument) {
    setBusyId(doc.id);
    try {
      await permanentDeleteDocument(doc);
      setConfirmDelete(null);
    } catch {
      // toast surfaced by provider
    } finally {
      setBusyId(null);
    }
  }

  async function runEmptyTrash() {
    setEmptying(true);
    try {
      for (const doc of trashedDocuments) {
        await permanentDeleteDocument(doc);
      }
      setConfirmEmpty(false);
    } catch {
      // toast surfaced by provider
    } finally {
      setEmptying(false);
    }
  }

  return (
    <div className="w-full animate-fade-in px-5 py-6 sm:px-8 sm:py-7">
      <div className="mb-6">
        <Link
          href="/home"
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-muted transition hover:bg-subtle hover:text-fg"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to workspace
        </Link>
      </div>

      <div className="mx-auto w-full max-w-5xl">
        <header className="mb-6 flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-subtle text-muted">
              <Trash2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-3xl font-extrabold tracking-tight">Trash</h1>
                {trashedDocuments.length > 0 ? (
                  <Badge tone="neutral">{trashedDocuments.length}</Badge>
                ) : null}
              </div>
              <p className="mt-0.5 text-sm text-muted">
                {activeWorkspace
                  ? `Deleted documents and canvases in ${activeWorkspace.name}. Restore items or remove them permanently.`
                  : 'Deleted documents and canvases appear here for recovery.'}
              </p>
            </div>
          </div>

          {trashedDocuments.length > 0 ? (
            <Button
              size="sm"
              variant="danger-ghost"
              className="self-start sm:self-auto"
              icon={<Trash2 className="h-4 w-4" />}
              onClick={() => setConfirmEmpty(true)}
            >
              Empty trash
            </Button>
          ) : null}
        </header>

        {trashedDocuments.length > 0 ? (
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div
              role="tablist"
              aria-label="Filter trashed items"
              className="inline-flex rounded-xl bg-subtle p-1"
            >
              {(
                [
                  ['all', 'All', counts.all],
                  ['doc', 'Documents', counts.doc],
                  ['canvas', 'Canvases', counts.canvas],
                ] as const
              ).map(([key, label, count]) => {
                const active = filter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(key)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition',
                      active ? 'bg-surface text-fg shadow-card' : 'text-muted hover:text-fg',
                    )}
                  >
                    <span>{label}</span>
                    <span className={cn('text-xs', active ? 'text-brand-ink' : 'text-faint')}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter trashed items…"
                aria-label="Filter trashed items"
                className="h-9 pl-9 text-sm"
              />
            </div>
          </div>
        ) : null}

        {trashedDocuments.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line-strong bg-surface/70 px-6 py-20 text-center">
            <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-subtle text-faint">
              <Trash2 className="h-5 w-5" />
            </div>
            <p className="text-base font-semibold">Trash is empty</p>
            <p className="mt-1 max-w-sm text-sm text-muted">
              Deleted documents and canvases will show up here so you can restore them anytime.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line-strong bg-surface/70 px-6 py-14 text-center">
            <p className="text-sm font-semibold">No matching items in trash</p>
            <p className="mt-1 text-xs text-muted">Try clearing your search or switching tabs.</p>
            <Button
              size="sm"
              variant="ghost"
              className="mt-3"
              onClick={() => {
                setFilter('all');
                setQuery('');
              }}
            >
              Reset filters
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
            {filtered.map((doc) => {
              const Icon = doc.type === 'canvas' ? LayoutGrid : FileText;
              const busy = busyId === doc.id || emptying;
              return (
                <li
                  key={doc.id}
                  className="flex flex-wrap items-center gap-3 px-4 py-3 transition-colors hover:bg-subtle/50 sm:flex-nowrap sm:px-5"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-subtle text-muted">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-fg">{doc.title}</span>
                      <Badge tone="neutral" className="hidden shrink-0 sm:inline-flex">
                        {doc.type === 'canvas' ? 'Canvas' : 'Document'}
                      </Badge>
                    </div>
                    <div
                      className="mt-0.5 text-xs text-muted"
                      title={new Date(doc.updatedAt).toLocaleString()}
                    >
                      Deleted {timeAgo(doc.updatedAt)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="soft"
                      icon={<RotateCcw className="h-3.5 w-3.5" />}
                      disabled={busy}
                      onClick={() => void runRestore(doc)}
                    >
                      Restore
                    </Button>
                    <IconButton
                      label={`Delete ${doc.title} forever`}
                      size="sm"
                      tone="danger"
                      disabled={busy}
                      onClick={() => setConfirmDelete(doc)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <Modal
        open={confirmDelete !== null}
        onOpenChange={(open) => !open && setConfirmDelete(null)}
        title="Delete permanently?"
        description={`"${confirmDelete?.title ?? ''}" will be permanently deleted and cannot be recovered.`}
      >
        <div className="flex justify-end gap-2">
          <Button onClick={() => setConfirmDelete(null)}>Cancel</Button>
          <Button
            variant="danger"
            loading={confirmDelete !== null && busyId === confirmDelete.id}
            onClick={() => confirmDelete && void runPermanentDelete(confirmDelete)}
          >
            Delete forever
          </Button>
        </div>
      </Modal>

      <Modal
        open={confirmEmpty}
        onOpenChange={(open) => !open && setConfirmEmpty(false)}
        title="Empty trash?"
        description={`All ${trashedDocuments.length} item${trashedDocuments.length === 1 ? '' : 's'} in trash will be permanently deleted. This action cannot be undone.`}
      >
        <div className="flex justify-end gap-2">
          <Button onClick={() => setConfirmEmpty(false)}>Cancel</Button>
          <Button variant="danger" loading={emptying} onClick={() => void runEmptyTrash()}>
            Empty trash
          </Button>
        </div>
      </Modal>
    </div>
  );
}
