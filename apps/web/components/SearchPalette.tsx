'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { CornerDownLeft, FileText, LayoutGrid, Loader2, Search, TriangleAlert, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, type ApiSearchResult } from '@/lib/api';
import { cn, timeAgo } from '@/lib/cn';
import { useWorkspace } from './WorkspaceProvider';

function renderSnippet(snippet: string): ReactNode {
  if (!snippet) return null;
  const parts = snippet.split(/(\[\[.*?\]\])/g);
  return parts.map((part, idx) => {
    if (part.startsWith('[[') && part.endsWith(']]')) {
      return (
        <mark key={idx} className="rounded bg-brand/25 px-0.5 text-fg">
          {part.slice(2, -2)}
        </mark>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function SearchPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { documents } = useWorkspace();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ApiSearchResult[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [isSearching, setIsSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);

  const recentDocs = useMemo(
    () =>
      [...documents]
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, 6),
    [documents],
  );

  useEffect(() => {
    if (!open) {
      setQuery('');
      setResults([]);
      setSelectedIdx(0);
      return;
    }
  }, [open]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!open || !trimmed) {
      setResults([]);
      setSearchFailed(false);
      setIsSearching(false);
      setSelectedIdx(0);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    setSearchFailed(false);
    const timer = setTimeout(() => {
      void api
        .search(trimmed)
        .then((res) => {
          if (cancelled) return;
          setResults(res.results);
          setSelectedIdx(0);
        })
        .catch(() => {
          if (!cancelled) {
            setResults([]);
            setSearchFailed(true);
          }
        })
        .finally(() => {
          if (!cancelled) setIsSearching(false);
        });
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  const hasQuery = Boolean(query.trim());
  const navigableIds = hasQuery ? results.map((r) => r.id) : recentDocs.map((d) => d.id);

  function openResult(docId: string) {
    onOpenChange(false);
    router.push(`/d/${docId}`);
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 animate-fade-in bg-black/40 backdrop-blur-[3px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 animate-fade-in overflow-hidden rounded-2xl border border-line bg-surface shadow-pop focus:outline-none focus-visible:outline-none focus-visible:ring-0"
        >
          <Dialog.Title className="sr-only">Search documents</Dialog.Title>

          <div className="flex items-center gap-3 border-b border-line px-4 py-3">
            {isSearching ? (
              <Loader2 className="h-[18px] w-[18px] shrink-0 animate-spin text-brand-ink" />
            ) : (
              <Search className="h-[18px] w-[18px] shrink-0 text-muted" />
            )}
            <input
              type="text"
              autoFocus
              value={query}
              aria-label="Search documents"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' && navigableIds.length > 0) {
                  e.preventDefault();
                  setSelectedIdx((i) => (i + 1) % navigableIds.length);
                } else if (e.key === 'ArrowUp' && navigableIds.length > 0) {
                  e.preventDefault();
                  setSelectedIdx((i) => (i - 1 + navigableIds.length) % navigableIds.length);
                } else if (e.key === 'Enter' && navigableIds[selectedIdx]) {
                  e.preventDefault();
                  openResult(navigableIds[selectedIdx]!);
                }
              }}
              placeholder="Search document titles and content…"
              className="w-full bg-transparent text-[15px] text-fg placeholder:text-faint focus:outline-none focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
            />
            {hasQuery ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="shrink-0 rounded-md p-1 text-muted transition hover:bg-subtle hover:text-fg"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
            <kbd className="hidden shrink-0 rounded-md border border-line bg-subtle px-1.5 py-0.5 font-sans text-[10px] font-semibold text-muted sm:inline-block">
              ESC
            </kbd>
          </div>

          <div className="max-h-[52vh] overflow-y-auto p-2">
            {!hasQuery ? (
              recentDocs.length > 0 ? (
                <div>
                  <div className="px-2.5 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wider text-faint">
                    Recent
                  </div>
                  <ul className="space-y-0.5" role="listbox" aria-label="Recent documents">
                    {recentDocs.map((doc, idx) => {
                      const active = idx === selectedIdx;
                      return (
                        <li key={doc.id} role="option" aria-selected={active}>
                          <button
                            type="button"
                            onClick={() => openResult(doc.id)}
                            onMouseEnter={() => setSelectedIdx(idx)}
                            className={cn(
                              'flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm transition-colors',
                              active ? 'bg-brand-soft text-brand-ink' : 'text-fg hover:bg-subtle',
                            )}
                          >
                            <span
                              aria-hidden
                              className={cn(
                                'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                                active ? 'bg-surface/80 text-brand-ink' : 'bg-subtle text-muted',
                              )}
                            >
                              {doc.type === 'canvas' ? (
                                <LayoutGrid className="h-4 w-4" />
                              ) : (
                                <FileText className="h-4 w-4" />
                              )}
                            </span>
                            <span className="min-w-0 flex-1 truncate font-medium">{doc.title}</span>
                            <span className="shrink-0 text-xs text-muted">
                              {timeAgo(doc.updatedAt)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : (
                <p className="px-3 py-10 text-center text-xs text-muted">
                  Type keywords to search across every document you can access.
                </p>
              )
            ) : isSearching && results.length === 0 ? (
              <div className="space-y-1.5 p-1">
                <div className="h-12 animate-pulse rounded-xl bg-subtle" />
                <div className="h-12 animate-pulse rounded-xl bg-subtle" />
              </div>
            ) : searchFailed ? (
              <p
                role="alert"
                className="flex items-center justify-center gap-2 px-3 py-10 text-center text-xs text-danger"
              >
                <TriangleAlert className="h-4 w-4" /> Search failed. Please try again.
              </p>
            ) : results.length === 0 ? (
              <p className="px-3 py-10 text-center text-xs text-muted">
                No matching documents found for &ldquo;{query.trim()}&rdquo;.
              </p>
            ) : (
              <ul className="space-y-0.5" role="listbox" aria-label="Search results">
                {results.map((item, idx) => {
                  const active = idx === selectedIdx;
                  return (
                    <li key={item.id} role="option" aria-selected={active}>
                      <button
                        type="button"
                        onClick={() => openResult(item.id)}
                        onMouseEnter={() => setSelectedIdx(idx)}
                        className={cn(
                          'flex w-full items-start gap-3 rounded-xl px-2.5 py-2.5 text-left text-sm transition-colors',
                          active ? 'bg-brand-soft' : 'hover:bg-subtle',
                        )}
                      >
                        <span
                          aria-hidden
                          className={cn(
                            'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                            active ? 'bg-surface/80 text-brand-ink' : 'bg-subtle text-muted',
                          )}
                        >
                          {item.type === 'canvas' ? (
                            <LayoutGrid className="h-4 w-4" />
                          ) : (
                            <FileText className="h-4 w-4" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div
                            className={cn(
                              'truncate font-medium',
                              active ? 'text-brand-ink' : 'text-fg',
                            )}
                          >
                            {item.title}
                          </div>
                          {item.snippet ? (
                            <div className="mt-0.5 line-clamp-2 text-xs text-muted">
                              {renderSnippet(item.snippet)}
                            </div>
                          ) : null}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-line bg-subtle/40 px-4 py-2 text-[11px] text-muted">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-sans text-[10px] font-medium">
                  ↑↓
                </kbd>
                Navigate
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="inline-flex items-center rounded border border-line bg-surface px-1 py-0.5 font-sans text-[10px] font-medium">
                  <CornerDownLeft className="h-2.5 w-2.5" />
                </kbd>
                Open
              </span>
            </div>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-sans text-[10px] font-medium">
                Esc
              </kbd>
              Close
            </span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
