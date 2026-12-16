'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { FileText, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { api, type ApiSearchResult } from '@/lib/api';

function renderSnippet(snippet: string): ReactNode {
  if (!snippet) return null;
  const parts = snippet.split(/(\[\[.*?\]\])/g);
  return parts.map((part, idx) => {
    if (part.startsWith('[[') && part.endsWith(']]')) {
      return (
        <mark
          key={idx}
          className="rounded bg-amber-200/80 px-0.5 text-slate-900 dark:bg-amber-800/70 dark:text-amber-100"
        >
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
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const timer = setTimeout(() => {
      void api
        .search(trimmed)
        .then((res) => {
          if (cancelled) return;
          setResults(res.results);
          setSelectedIdx(0);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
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
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          aria-label="Search documents"
          className="fixed left-1/2 top-20 z-50 w-full max-w-lg -translate-x-1/2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        >
          <Dialog.Title className="sr-only">Search documents</Dialog.Title>
          <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2.5 dark:border-slate-800">
            <Search className="h-4 w-4 text-slate-400" />
            <input
              type="text"
              autoFocus
              value={query}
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
              placeholder="Search document titles and content..."
              className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
            />
            <kbd className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-400 dark:border-slate-700">
              ESC
            </kbd>
          </div>

          <div className="max-h-80 overflow-y-auto p-2">
            {!query.trim() ? (
              <p className="px-3 py-6 text-center text-xs text-slate-500">
                Type keywords to search across all documents you can access.
              </p>
            ) : isSearching ? (
              <p className="px-3 py-6 text-center text-xs text-slate-500">Searching...</p>
            ) : results.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-slate-500">
                No matching documents found.
              </p>
            ) : (
              <ul className="space-y-1">
                {results.map((item, idx) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => openResult(item.id)}
                      className={`flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition ${
                        idx === selectedIdx
                          ? 'bg-slate-100 dark:bg-slate-800'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                          {item.title}
                        </div>
                        {item.snippet && (
                          <div className="mt-0.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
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
