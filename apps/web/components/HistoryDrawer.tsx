'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, RotateCcw, X } from 'lucide-react';
import { useState } from 'react';
import { api, ApiClientError } from '@/lib/api';
import { cn, timeAgo } from '@/lib/cn';
import { useToast } from './ToastProvider';
import { Button, IconButton, Modal } from './ui';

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
          className="fixed bottom-0 right-0 top-14 z-30 flex w-full max-w-xs animate-slide-in-right flex-col border-l border-line bg-surface shadow-pop"
        >
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <History className="h-4 w-4 text-brand-ink" />
              <span>Version history</span>
            </div>
            <IconButton label="Close history" size="sm" onClick={() => onOpenChange(false)}>
              <X className="h-4 w-4" />
            </IconButton>
          </div>

          {canEdit && (
            <form
              className="flex gap-1.5 border-b border-line p-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!label.trim()) return;
                createMutation.mutate(label.trim());
              }}
            >
              <input
                type="text"
                placeholder="Name this version…"
                maxLength={120}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="h-8 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-2.5 text-xs shadow-card placeholder:text-faint focus:border-brand focus:shadow-ring focus:outline-none"
              />
              <Button
                type="submit"
                size="sm"
                variant="primary"
                loading={createMutation.isPending}
                disabled={!label.trim()}
              >
                Save
              </Button>
            </form>
          )}

          <div className="flex-1 overflow-y-auto p-2">
            {isLoading ? (
              <div className="space-y-1.5">
                <div className="h-10 animate-pulse rounded-lg bg-subtle" />
                <div className="h-10 animate-pulse rounded-lg bg-subtle" />
              </div>
            ) : versionsData && versionsData.length > 0 ? (
              <ul className="space-y-1">
                {versionsData.map((v) => {
                  const active = selectedId === v.id;
                  return (
                    <li key={v.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(v.id)}
                        aria-pressed={active}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors',
                          active
                            ? 'border-brand/60 bg-brand-soft/80'
                            : 'border-transparent hover:bg-subtle',
                        )}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-medium leading-tight">
                            {v.label ?? 'Auto snapshot'}
                          </div>
                          <div
                            className="mt-0.5 text-xs text-muted"
                            title={new Date(v.createdAt).toLocaleString()}
                          >
                            {timeAgo(v.createdAt)}
                          </div>
                        </div>
                        <span
                          className={cn(
                            'shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide',
                            v.kind === 'manual'
                              ? 'bg-brand-soft text-brand-ink'
                              : 'bg-subtle text-muted',
                          )}
                        >
                          {v.kind}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="flex flex-col items-center px-6 py-14 text-center">
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft text-brand-ink">
                  <History className="h-5 w-5" />
                </div>
                <p className="text-sm font-medium">No saved versions yet</p>
                <p className="mt-1 text-xs text-muted">
                  Name a version above to create a restore point.
                </p>
              </div>
            )}
          </div>

          {selectedId && (
            <div className="border-t border-line bg-subtle/60 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                  Read-only preview
                </span>
                {canEdit && (
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<RotateCcw className="h-3.5 w-3.5" />}
                    onClick={() => setConfirmRestoreId(selectedId)}
                  >
                    Restore
                  </Button>
                )}
              </div>
              <div className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded-xl border border-line bg-surface p-3 text-xs leading-relaxed">
                {previewLoading ? (
                  <div className="space-y-2 py-1" aria-label="Loading preview">
                    <div className="h-3 w-3/4 animate-pulse rounded bg-subtle" />
                    <div className="h-3 w-full animate-pulse rounded bg-subtle" />
                    <div className="h-3 w-2/3 animate-pulse rounded bg-subtle" />
                  </div>
                ) : (
                  <>
                    {previewData?.shapeCount ? (
                      <div className="mb-1 text-muted">
                        Canvas with {previewData.shapeCount}{' '}
                        {previewData.shapeCount === 1 ? 'item' : 'items'}
                      </div>
                    ) : null}
                    {previewData?.plainText ||
                      (previewData?.shapeCount ? null : (
                        <span className="italic text-muted">Empty document</span>
                      ))}
                  </>
                )}
              </div>
            </div>
          )}
        </aside>
      )}

      <Modal
        open={Boolean(confirmRestoreId)}
        onOpenChange={(isOpen) => !isOpen && setConfirmRestoreId(null)}
        title="Restore this version?"
        description="The current content is replaced by this snapshot as a new edit that every collaborator sees. Nothing is lost: you can restore again from history."
      >
        <div className="flex justify-end gap-2">
          <Button onClick={() => setConfirmRestoreId(null)}>Cancel</Button>
          <Button
            variant="primary"
            loading={restoreMutation.isPending}
            onClick={() => confirmRestoreId && restoreMutation.mutate(confirmRestoreId)}
          >
            Restore version
          </Button>
        </div>
      </Modal>
    </>
  );
}
