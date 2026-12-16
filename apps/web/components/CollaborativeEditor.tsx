'use client';

import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useEffect, useMemo, useState } from 'react';
import { canEditRole, type Role } from '@collabdocs/shared';
import { CollabProvider, colorForUserId, type CollabStatus } from '@/lib/collab/provider';
import { EditorToolbar } from './EditorToolbar';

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
  const canEdit = canEditRole(role);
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

  useEffect(() => {
    const unsubStatus = provider.on('status', setStatus);
    const unsubSaved = provider.on('localSaved', setLocalSaved);
    provider.connect();
    return () => {
      unsubStatus();
      unsubSaved();
      provider.destroy();
    };
  }, [provider]);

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
        {!canEdit && (
          <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
            Read-only ({role})
          </span>
        )}
      </div>

      <EditorToolbar editor={editor} readOnly={!canEdit} />

      <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-8">
        <h1 className="mb-6 text-3xl font-bold tracking-tight">{title}</h1>
        <EditorContent editor={editor} className="collab-editor min-h-[360px] focus:outline-none" />
      </div>
    </div>
  );
}
