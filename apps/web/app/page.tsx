'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';
import { useToast } from '@/components/ToastProvider';
import { api, ApiClientError } from '@/lib/api';

export default function HomePage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [quickTitle, setQuickTitle] = useState('');

  const { data: workspaces } = useQuery({
    queryKey: ['workspaces'],
    queryFn: async () => (await api.listWorkspaces()).workspaces,
    enabled: Boolean(user),
  });

  const activeWorkspace = workspaces?.[0] ?? null;

  const { data: documents, isLoading } = useQuery({
    queryKey: ['documents', activeWorkspace?.id ?? 'all'],
    queryFn: async () => (await api.listDocuments(activeWorkspace?.id)).documents,
    enabled: Boolean(user && activeWorkspace),
  });

  const createDoc = useMutation({
    mutationFn: (title: string) => {
      if (!activeWorkspace) throw new Error('No active workspace');
      return api.createDocument({ workspaceId: activeWorkspace.id, title });
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
      setQuickTitle('');
      notify(`Created "${res.document.title}"`, 'success');
      router.push(`/d/${res.document.id}`);
    },
    onError: (err) => {
      notify(err instanceof ApiClientError ? err.message : 'Failed to create document', 'error');
    },
  });

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Documents</h1>
            <p className="text-sm text-slate-500">
              {activeWorkspace ? `Workspace: ${activeWorkspace.name}` : 'Select a workspace'}
            </p>
          </div>

          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!quickTitle.trim()) return;
              createDoc.mutate(quickTitle.trim());
            }}
          >
            <input
              type="text"
              placeholder="New document title..."
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-slate-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              type="submit"
              disabled={!activeWorkspace || createDoc.isPending || !quickTitle.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
            >
              <Plus className="h-4 w-4" />
              Create document
            </button>
          </form>
        </div>

        <div className="mt-8">
          {isLoading ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="h-20 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-900" />
              <div className="h-20 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-900" />
            </div>
          ) : documents && documents.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {documents.map((doc) => (
                <Link
                  key={doc.id}
                  href={`/d/${doc.id}`}
                  className="flex items-start gap-3 rounded-lg border border-slate-200 p-4 transition hover:border-slate-400 hover:bg-slate-50/70 dark:border-slate-800 dark:hover:border-slate-700 dark:hover:bg-slate-900/60"
                >
                  <FileText className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{doc.title}</div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                      <span className="capitalize">{doc.role ?? 'viewer'}</span>
                      <span>·</span>
                      <span>Updated {new Date(doc.updatedAt).toLocaleDateString()}</span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center dark:border-slate-700">
              <p className="text-sm text-slate-500">
                No documents in this workspace yet. Enter a title above to create your first one.
              </p>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
