'use client';

import { FileText, LayoutGrid, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { ApiDocument } from '@/lib/api';
import { timeAgo } from '@/lib/cn';
import { Button, IconButton, Modal } from './ui';
import { useWorkspace } from './WorkspaceProvider';

export function TrashModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { activeWorkspace, trashedDocuments, restoreDocument, permanentDeleteDocument } =
    useWorkspace();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function runAction(doc: ApiDocument, action: () => Promise<void>) {
    setBusyId(doc.id);
    try {
      await action();
    } catch {
      // toast surfaced by provider
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Trash"
      description={
        activeWorkspace
          ? `Deleted documents in ${activeWorkspace.name}. Restore items or remove them forever.`
          : 'Deleted documents.'
      }
      className="max-w-lg"
    >
      {trashedDocuments.length > 0 ? (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {trashedDocuments.map((doc) => {
            const Icon = doc.type === 'canvas' ? LayoutGrid : FileText;
            const busy = busyId === doc.id;
            return (
              <li key={doc.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-subtle text-muted">
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{doc.title}</div>
                  <div className="text-xs text-muted">Deleted {timeAgo(doc.updatedAt)}</div>
                </div>
                <Button
                  size="sm"
                  variant="soft"
                  icon={<RotateCcw className="h-3.5 w-3.5" />}
                  disabled={busy}
                  onClick={() => void runAction(doc, () => restoreDocument(doc))}
                >
                  Restore
                </Button>
                <IconButton
                  label={`Delete ${doc.title} forever`}
                  size="sm"
                  tone="danger"
                  disabled={busy}
                  onClick={() => void runAction(doc, () => permanentDeleteDocument(doc))}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </IconButton>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center">
          <Trash2 className="mx-auto mb-2 h-6 w-6 text-faint" />
          <p className="text-sm font-medium">Trash is empty</p>
          <p className="mt-0.5 text-xs text-muted">
            Deleted documents and canvases will appear here for recovery.
          </p>
        </div>
      )}
    </Modal>
  );
}
