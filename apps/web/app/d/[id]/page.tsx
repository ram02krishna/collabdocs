'use client';

import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { api, ApiClientError } from '@/lib/api';

export default function DocumentPlaceholderPage() {
  const params = useParams<{ id: string }>();
  const docId = params.id;

  const { data, isLoading, error } = useQuery({
    queryKey: ['document', docId],
    queryFn: () => api.getDocument(docId),
    enabled: Boolean(docId),
  });

  return (
    <AppShell
      topBarExtra={
        data ? (
          <div className="flex items-center gap-2">
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {data.document.title}
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs capitalize text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {data.role}
            </span>
          </div>
        ) : null
      }
    >
      <div className="mx-auto max-w-3xl p-8">
        {isLoading ? (
          <div className="h-40 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-900" />
        ) : error ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
            {error instanceof ApiClientError ? error.message : 'Unable to load document'}
          </div>
        ) : data ? (
          <div className="space-y-4">
            <h1 className="text-3xl font-bold tracking-tight">{data.document.title}</h1>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              Editor placeholder for document <code>{data.document.id}</code>. Local-first TipTap +
              Yjs editing arrives in Phase 4.
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
