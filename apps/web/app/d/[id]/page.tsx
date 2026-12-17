'use client';

import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';
import { CollaborativeCanvas } from '@/components/CollaborativeCanvas';
import { CollaborativeEditor } from '@/components/CollaborativeEditor';
import { api, ApiClientError } from '@/lib/api';

export default function DocumentEditorPage() {
  const params = useParams<{ id: string }>();
  const docId = params.id;
  const { user } = useAuth();

  const { data, isLoading, error } = useQuery({
    queryKey: ['document', docId],
    queryFn: () => api.getDocument(docId),
    enabled: Boolean(docId && user),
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
      {isLoading ? (
        <div className="mx-auto max-w-3xl p-8">
          <div className="h-40 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-900" />
        </div>
      ) : error ? (
        <div className="mx-auto max-w-3xl p-8">
          <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
            {error instanceof ApiClientError ? error.message : 'Unable to load document'}
          </div>
        </div>
      ) : data && user ? (
        data.document.type === 'canvas' ? (
          <CollaborativeCanvas
            docId={data.document.id}
            title={data.document.title}
            role={data.role}
            user={{ id: user.id, name: user.name }}
          />
        ) : (
          <CollaborativeEditor
            docId={data.document.id}
            title={data.document.title}
            role={data.role}
            user={{ id: user.id, name: user.name }}
          />
        )
      ) : null}
    </AppShell>
  );
}
