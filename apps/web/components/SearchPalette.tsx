'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { FileText, LayoutGrid, Search, TriangleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { api, type ApiSearchResult } from '@/lib/api';
import { cn } from '@/lib/cn';

function renderSnippet(snippet: string): ReactNode {
  if (!snippet) return null;
  const parts = snippet.split(/(\[\[.*?\]\])/g);
  return parts.map((part, idx) => {
    if (part.startsWith('[[') && part.endsWith(']]')) {
      return (
        <mark key={idx} className="rounded bg-brand/20 px-0.5 text-fg">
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
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ApiSearchResult[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [isSearching, setIsSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);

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

  function openResult(docId: string) {
    onOpenChange(false);
    router.push(`/d/${docId}`);
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 animate-fade-in bg-fg/25 backdrop-blur-[3px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 top-[12vh] z-50 mx-auto w-[calc(100vw-2rem)] max-w-xl animate-slide-up overflow-hidden rounded-3xl bg-surface shadow-pop focus:outline-none"
        >
          <Dialog.Title className="sr-only">Search documents</Dialog.Title>
          <div className="flex items-center gap-3 border-b border-line px-5 py-3.5">
            <Search className="h-[18px] w-[18px] shrink-0 text-muted" />
            <input
              type="text"
              autoFocus
              value={query}
              aria-label="Search documents"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' && results.length > 0) {
                  e.preventDefault();
                  setSelectedIdx((i) => (i + 1) % results.length);
                } else if (e.key === 'ArrowUp' && results.length > 0) {
                  e.preventDefault();
                  setSelectedIdx((i) => (i - 1 + results.length) % results.length);
                } else if (e.key === 'Enter' && results[selectedIdx]) {
                  e.preventDefault();
                  openResult(results[selectedIdx]!.id);
                }
              }}
              placeholder="Search document titles and content…"
              className="w-full bg-transparent text-[15px] placeholder:text-faint focus:outline-none"
            />
            <kbd className="shrink-0 rounded-md border border-line-strong bg-subtle px-1.5 py-0.5 font-sans text-[10px] font-semibold text-muted">
              ESC
            </kbd>
          </div>

          <div className="max-h-[50vh] overflow-y-auto p-2.5">
            {!query.trim() ? (
              <p className="px-3 py-8 text-center text-xs text-muted">
                Type keywords to search across every document you can access.
              </p>
            ) : isSearching ? (
              <p className="px-3 py-8 text-center text-xs text-muted">Searching…</p>
            ) : searchFailed ? (
              <p
                role="alert"
                className="flex items-center justify-center gap-2 px-3 py-8 text-center text-xs text-danger"
              >
                <TriangleAlert className="h-4 w-4" /> Search failed. Please try again.
              </p>
            ) : results.length === 0 ? (
              <p className="px-3 py-8 text-center text-xs text-muted">
                No matching documents found.
              </p>
            ) : (
              <ul className="space-y-1" role="listbox" aria-label="Search results">
                {results.map((item, idx) => (
                  <li key={item.id} role="option" aria-selected={idx === selectedIdx}>
                    <button
                      type="button"
                      onClick={() => openResult(item.id)}
                      onMouseEnter={() => setSelectedIdx(idx)}
                      className={cn(
                        'flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors',
                        idx === selectedIdx ? 'bg-brand-soft' : 'hover:bg-subtle',
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                          item.type === 'canvas'
                            ? 'bg-brand-soft text-brand-ink'
                            : 'bg-subtle text-muted',
                        )}
                      >
                        {item.type === 'canvas' ? (
                          <LayoutGrid className="h-4 w-4" />
                        ) : (
                          <FileText className="h-4 w-4" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{item.title}</div>
                        {item.snippet && (
                          <div className="mt-0.5 line-clamp-2 text-xs text-muted">
                            {renderSnippet(item.snippet)}
                          </div>
                        )}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
