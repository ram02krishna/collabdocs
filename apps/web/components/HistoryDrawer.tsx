'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, RotateCcw, X } from 'lucide-react';
import { useState } from 'react';
import { api, ApiClientError } from '@/lib/api';
import { useToast } from './ToastProvider';

interface HistoryDrawerProps {
  docId: string;
  canEdit: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function HistoryDrawer({ docId, canEdit, open, onOpenChange }: HistoryDrawerProps) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [label, setLabel] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);

  const { data: versionsData, isLoading } = useQuery({
    queryKey: ['versions', docId],
    queryFn: async () => (await api.listVersions(docId)).versions,
    enabled: open,
  });

  const { data: previewData, isLoading: previewLoading } = useQuery({
    queryKey: ['version', docId, selectedId],
    queryFn: async () => (await api.getVersion(docId, selectedId!)).version,
    enabled: open && Boolean(selectedId),
  });

  const createMutation = useMutation({
    mutationFn: (versionLabel: string) => api.createVersion(docId, { label: versionLabel }),
    onSuccess: (res) => {
      setLabel('');
      setSelectedId(res.version.id);
      void queryClient.invalidateQueries({ queryKey: ['versions', docId] });
      notify('Saved named version', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiClientError ? err.message : 'Failed to save version', 'error');
    },
  });

  const restoreMutation = useMutation({
    mutationFn: (versionId: string) => api.restoreVersion(docId, versionId),
    onSuccess: () => {
      setConfirmRestoreId(null);
      void queryClient.invalidateQueries({ queryKey: ['versions', docId] });
      notify('Version restored across all connected collaborators', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiClientError ? err.message : 'Failed to restore version', 'error');
    },
  });

  return (
    <>
      {open && (
        <aside
          aria-label="Version history"
          className="fixed inset-y-0 right-0 z-30 flex w-96 max-w-full flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-950"
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <div className="flex items-center gap-2 font-semibold">
              <History className="h-4 w-4" />
              <span>Version History</span>
            </div>
            <button
              type="button"
              aria-label="Close history"
              onClick={() => onOpenChange(false)}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {canEdit && (
            <form
              className="flex gap-2 border-b border-slate-200 p-3 dark:border-slate-800"
              onSubmit={(e) => {
                e.preventDefault();
                if (!label.trim()) return;
                createMutation.mutate(label.trim());
              }}
            >
              <input
                type="text"
                placeholder="Save named version..."
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-slate-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
              <button
                type="submit"
                disabled={createMutation.isPending || !label.trim()}
                className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
              >
                Save
              </button>
            </form>
          )}

          <div className="flex-1 overflow-y-auto p-3">
            {isLoading ? (
              <div className="space-y-2">
                <div className="h-12 animate-pulse rounded bg-slate-100 dark:bg-slate-900" />
                <div className="h-12 animate-pulse rounded bg-slate-100 dark:bg-slate-900" />
              </div>
            ) : versionsData && versionsData.length > 0 ? (
              <ul className="space-y-1.5">
                {versionsData.map((v) => {
                  const active = selectedId === v.id;
                  return (
                    <li key={v.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(v.id)}
                        className={`w-full rounded-lg border p-2.5 text-left text-sm transition ${
                          active
                            ? 'border-slate-900 bg-slate-50 dark:border-slate-200 dark:bg-slate-900'
                            : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium">{v.label ?? 'Auto snapshot'}</span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {v.kind}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-slate-500">
                          {new Date(v.createdAt).toLocaleString()}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-8 text-center text-xs text-slate-500">No saved versions yet.</p>
            )}
          </div>

          {selectedId && (
            <div className="border-t border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/60">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Read-only preview
                </span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setConfirmRestoreId(selectedId)}
                    className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restore
                  </button>
                )}
              </div>
              <div className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
                {previewLoading
                  ? 'Loading preview...'
                  : previewData?.plainText || '(Empty document)'}
              </div>
            </div>
          )}
        </aside>
      )}

      <Dialog.Root
        open={Boolean(confirmRestoreId)}
        onOpenChange={(isOpen) => !isOpen && setConfirmRestoreId(null)}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <Dialog.Title className="text-base font-semibold">Restore version?</Dialog.Title>
            <Dialog.Description className="mt-1.5 text-sm text-slate-500">
              This replaces the current document content with the selected snapshot as a forward
              edit visible to all collaborators.
            </Dialog.Description>
            <div className="mt-4 flex justify-end gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                disabled={restoreMutation.isPending}
                onClick={() => confirmRestoreId && restoreMutation.mutate(confirmRestoreId)}
                className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
              >
                {restoreMutation.isPending ? 'Restoring...' : 'Confirm restore'}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
