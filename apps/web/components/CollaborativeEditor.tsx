'use client';

import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { History, Share2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { WS_CLOSE_CODE, canEditRole, type Role } from '@collabdocs/shared';
import { CollabProvider, colorForUserId, type CollabStatus } from '@/lib/collab/provider';
import { isAllowedLinkUri } from '@/lib/collab/sanitize';
import { EditorToolbar } from './EditorToolbar';
import { HistoryDrawer } from './HistoryDrawer';
import { ShareDialog } from './ShareDialog';
import { useToast } from './ToastProvider';

interface OnlineUser {
  clientId: number;
  id: string;
  name: string;
  color: string;
}

interface CollaborativeEditorProps {
  docId: string;
  title: string;
  role: Role;
  user: {
    id: string;
    name: string;
  };
}

export function CollaborativeEditor({ docId, title, role, user }: CollaborativeEditorProps) {
  const { notify } = useToast();
  const [effectiveRole, setEffectiveRole] = useState<Role>(role);
  const canEdit = canEditRole(effectiveRole);

  useEffect(() => {
    setEffectiveRole(role);
  }, [role]);

  const provider = useMemo(
    () =>
      new CollabProvider({
        docId,
        user: { id: user.id, name: user.name },
      }),
    [docId, user.id, user.name],
  );

  const [status, setStatus] = useState<CollabStatus>(provider.status);
  const [localSaved, setLocalSaved] = useState<boolean>(provider.localSaved);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [revokedReason, setRevokedReason] = useState<string | null>(null);

  useEffect(() => {
    const syncOnlineUsers = () => {
      const states = provider.awareness.getStates();
      const users: OnlineUser[] = [];
      for (const [clientId, state] of states.entries()) {
        const u = (state as { user?: { id?: string; name?: string; color?: string } }).user;
        if (u && typeof u.name === 'string') {
          users.push({
            clientId,
            id: u.id ?? String(clientId),
            name: u.name,
            color: u.color ?? colorForUserId(u.id ?? String(clientId)),
          });
        }
      }
      setOnlineUsers(users);
    };

    syncOnlineUsers();
    const unsubStatus = provider.on('status', setStatus);
    const unsubSaved = provider.on('localSaved', setLocalSaved);
    const unsubAwareness = provider.on('awareness', syncOnlineUsers);
    const unsubControl = provider.on('control', (event) => {
      if (event.type === 'role_changed' && event.userId === user.id) {
        setEffectiveRole(event.role);
        notify(`Your role was updated to ${event.role}`, 'info');
      } else if (event.type === 'doc_deleted') {
        setRevokedReason('This document was deleted.');
        notify('This document was deleted', 'error');
      } else if (event.type === 'access_revoked' && event.userId === user.id) {
        setRevokedReason('Your access to this document was revoked.');
      }
    });
    const unsubClosed = provider.on('closed', ({ code, reason }) => {
      if (code === WS_CLOSE_CODE.FORBIDDEN) {
        setRevokedReason(reason || 'Access to this document was revoked.');
        notify('Access to this document was revoked', 'error');
      }
    });

    provider.connect();

    return () => {
      unsubStatus();
      unsubSaved();
      unsubAwareness();
      unsubControl();
      unsubClosed();
      provider.destroy();
    };
  }, [provider, notify, user.id]);

  const editor = useEditor(
    {
      immediatelyRender: false,
      editable: canEdit,
      extensions: [
        StarterKit.configure({
          undoRedo: false,
          link: false,
        }),
        Placeholder.configure({
          placeholder: 'Start writing...',
        }),
        Link.configure({
          openOnClick: false,
          protocols: ['http', 'https', 'mailto'],
          isAllowedUri: (url) => isAllowedLinkUri(url),
        }),
        TaskList,
        TaskItem.configure({
          nested: true,
        }),
        Collaboration.configure({
          document: provider.doc,
          field: 'content',
          provider,
        }),
        CollaborationCaret.configure({
          provider,
          user: {
            name: user.name,
            color: colorForUserId(user.id),
          },
        }),
      ],
    },
    [provider],
  );

  useEffect(() => {
    if (editor) {
      editor.setEditable(canEdit);
    }
  }, [editor, canEdit]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-6 py-2 text-xs text-slate-500 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <span
            data-testid="sync-status"
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium ${
              status === 'synced'
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                : status === 'connecting'
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                status === 'synced'
                  ? 'bg-emerald-500'
                  : status === 'connecting'
                    ? 'bg-amber-500'
                    : 'bg-slate-400'
              }`}
            />
            {status === 'synced' ? 'Synced' : status === 'connecting' ? 'Connecting' : 'Offline'}
          </span>
          {localSaved && (
            <span data-testid="saved-locally" className="text-slate-500 dark:text-slate-400">
              Saved locally
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div data-testid="online-users" className="flex items-center gap-1.5">
            {onlineUsers.map((u) => (
              <span
                key={u.clientId}
                title={u.name}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: u.color }} />
                <span className="max-w-[90px] truncate">{u.name}</span>
              </span>
            ))}
          </div>

          {!canEdit && (
            <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
              Read-only ({effectiveRole})
            </span>
          )}

          {effectiveRole === 'owner' && (
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share
            </button>
          )}

          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <History className="h-3.5 w-3.5" />
            History
          </button>
        </div>
      </div>

      {revokedReason && (
        <div
          role="alert"
          data-testid="revoked-banner"
          className="border-b border-red-200 bg-red-50 px-6 py-2 text-xs font-medium text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300"
        >
          {revokedReason}
        </div>
      )}

      <EditorToolbar editor={editor} readOnly={!canEdit} />

      <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-8">
        <h1 className="mb-6 text-3xl font-bold tracking-tight">{title}</h1>
        <EditorContent editor={editor} className="collab-editor min-h-[360px] focus:outline-none" />
      </div>

      <HistoryDrawer
        docId={docId}
        canEdit={canEdit}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
      />
      <ShareDialog docId={docId} open={shareOpen} onOpenChange={setShareOpen} />
    </div>
  );
}
