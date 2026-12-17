'use client';

import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import { Table } from '@tiptap/extension-table';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { TableRow } from '@tiptap/extension-table-row';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Download, Eye, History, MessageSquare, Share2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WS_CLOSE_CODE, canCommentRole, canEditRole, type Role } from '@collabdocs/shared';
import { Callout } from '@/lib/collab/extensions/callout';
import { CodeBlockWithLang } from '@/lib/collab/extensions/codeBlockWithLang';
import { CollabImage } from '@/lib/collab/extensions/collabImage';
import { CommentHighlightExtension } from '@/lib/collab/extensions/commentHighlight';
import { resolveCollaboratorCursorPos, scrollEditorToPos } from '@/lib/collab/follow';
import {
  proseMirrorJsonToMarkdown,
  sanitizeMarkdownFilename,
  type ProseMirrorNodeJson,
} from '@/lib/collab/markdown';
import { CollabProvider, colorForUserId, type CollabStatus } from '@/lib/collab/provider';
import { api, ApiClientError, type ApiComment } from '@/lib/api';
import { isAllowedLinkUri } from '@/lib/collab/sanitize';
import { filterSlashCommands, type SlashCommandItem } from '@/lib/collab/slashCommands';
import { CommentsSidebar } from './CommentsSidebar';
import { EditorToolbar } from './EditorToolbar';
import { HistoryDrawer } from './HistoryDrawer';
import { ShareDialog } from './ShareDialog';
import { SlashMenu } from './SlashMenu';
import { useToast } from './ToastProvider';

interface OnlineUser {
  clientId: number;
  id: string;
  name: string;
  color: string;
}

interface SlashMenuState {
  open: boolean;
  query: string;
  from: number;
  to: number;
  selectedIndex: number;
  position: { top: number; left: number };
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
  const canComment = canCommentRole(effectiveRole);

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
  const [followingClientId, setFollowingClientId] = useState<number | null>(null);
  const followingClientIdRef = useRef<number | null>(null);
  followingClientIdRef.current = followingClientId;
  const [historyOpen, setHistoryOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentRefreshSignal, setCommentRefreshSignal] = useState(0);
  const commentsRef = useRef<ApiComment[]>([]);
  const [shareOpen, setShareOpen] = useState(false);
  const [revokedReason, setRevokedReason] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [slashState, setSlashState] = useState<SlashMenuState>({
    open: false,
    query: '',
    from: 0,
    to: 0,
    selectedIndex: 0,
    position: { top: 0, left: 0 },
  });
  const slashRef = useRef(slashState);
  slashRef.current = slashState;

  const filteredSlashItems = useMemo(
    () => filterSlashCommands(slashState.query),
    [slashState.query],
  );
  const filteredSlashRef = useRef(filteredSlashItems);
  filteredSlashRef.current = filteredSlashItems;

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

      const activeFollowId = followingClientIdRef.current;
      if (activeFollowId !== null) {
        const targetState = states.get(activeFollowId) as Record<string, unknown> | undefined;
        if (!targetState) {
          setFollowingClientId(null);
          notify('Followed collaborator left the document', 'info');
        } else if (editorRef.current) {
          const pos = resolveCollaboratorCursorPos(editorRef.current, targetState);
          if (pos !== null) {
            scrollEditorToPos(editorRef.current, pos);
          }
        }
      }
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
      } else if (event.type === 'comment_updated') {
        setCommentRefreshSignal((n) => n + 1);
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

  const executeSlashCommand = useCallback(
    (activeEditor: Editor, item: SlashCommandItem, range: { from: number; to: number }) => {
      activeEditor.chain().focus().deleteRange(range).run();

      switch (item.id) {
        case 'heading1':
          activeEditor.chain().focus().setHeading({ level: 1 }).run();
          break;
        case 'heading2':
          activeEditor.chain().focus().setHeading({ level: 2 }).run();
          break;
        case 'heading3':
          activeEditor.chain().focus().setHeading({ level: 3 }).run();
          break;
        case 'bulletList':
          activeEditor.chain().focus().toggleBulletList().run();
          break;
        case 'orderedList':
          activeEditor.chain().focus().toggleOrderedList().run();
          break;
        case 'taskList':
          activeEditor.chain().focus().toggleTaskList().run();
          break;
        case 'blockquote':
          activeEditor.chain().focus().toggleBlockquote().run();
          break;
        case 'codeBlock':
          activeEditor.chain().focus().setCodeBlock().run();
          break;
        case 'callout':
          activeEditor
            .chain()
            .focus()
            .insertContent({
              type: 'callout',
              attrs: { tone: 'info' },
              content: [{ type: 'paragraph' }],
            })
            .run();
          break;
        case 'divider':
          activeEditor.chain().focus().setHorizontalRule().run();
          break;
        case 'table':
          activeEditor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
          break;
        case 'image':
          fileInputRef.current?.click();
          break;
        default:
          break;
      }

      setSlashState((prev) => ({ ...prev, open: false }));
    },
    [],
  );

  const handleImageFile = useCallback(
    async (file: File) => {
      const activeEditor = editorRef.current;
      if (!activeEditor || !canEdit) return;
      const allowedMimes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
      if (!allowedMimes.includes(file.type as (typeof allowedMimes)[number])) {
        notify('Only PNG, JPEG, WebP, and GIF images are supported', 'error');
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        notify('Image exceeds 5 MB limit', 'error');
        return;
      }

      const uploadId = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      activeEditor
        .chain()
        .focus()
        .insertContent({
          type: 'collabImage',
          attrs: { uploading: true, uploadId, alt: file.name },
        })
        .run();

      const updateNodeAttrs = (attrs: Record<string, unknown>) => {
        activeEditor.state.doc.descendants((node, pos) => {
          if (node.type.name === 'collabImage' && node.attrs.uploadId === uploadId) {
            const tr = activeEditor.state.tr.setNodeMarkup(pos, undefined, {
              ...node.attrs,
              ...attrs,
            });
            activeEditor.view.dispatch(tr);
            return false;
          }
          return true;
        });
      };

      const removePlaceholder = () => {
        activeEditor.state.doc.descendants((node, pos) => {
          if (node.type.name === 'collabImage' && node.attrs.uploadId === uploadId) {
            const tr = activeEditor.state.tr.delete(pos, pos + node.nodeSize);
            activeEditor.view.dispatch(tr);
            return false;
          }
          return true;
        });
      };

      try {
        setUploadProgress(5);
        const presign = await api.presignUpload({
          docId,
          mime: file.type as (typeof allowedMimes)[number],
          sizeBytes: file.size,
        });

        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('PUT', presign.uploadUrl);
          xhr.setRequestHeader('Content-Type', file.type);
          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable) {
              setUploadProgress(Math.round((ev.loaded / ev.total) * 100));
            }
          };
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) resolve();
            else reject(new Error(`Upload failed (${xhr.status})`));
          };
          xhr.onerror = () => reject(new Error('Upload network error'));
          xhr.send(file);
        });

        updateNodeAttrs({
          objectKey: presign.objectKey,
          uploading: false,
          uploadId: null,
        });
        notify('Image uploaded', 'success');
      } catch (err) {
        removePlaceholder();
        notify(err instanceof ApiClientError ? err.message : 'Failed to upload image', 'error');
      } finally {
        setUploadProgress(null);
      }
    },
    [canEdit, docId, notify],
  );

  const editor = useEditor(
    {
      immediatelyRender: false,
      editable: canEdit,
      extensions: [
        StarterKit.configure({
          undoRedo: false,
          link: false,
          codeBlock: false,
        }),
        CodeBlockWithLang,
        Callout,
        CollabImage.configure({ docId }),
        CommentHighlightExtension.configure({
          getComments: () => commentsRef.current,
        }),
        Table.configure({ resizable: false }),
        TableRow,
        TableHeader,
        TableCell,
        Placeholder.configure({
          placeholder: 'Type "/" for commands or start writing...',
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
      editorProps: {
        handleKeyDown: (view, event) => {
          if (!slashRef.current.open) return false;
          const items = filteredSlashRef.current;

          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setSlashState((prev) => ({
              ...prev,
              selectedIndex: items.length === 0 ? 0 : (prev.selectedIndex + 1) % items.length,
            }));
            return true;
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            setSlashState((prev) => ({
              ...prev,
              selectedIndex:
                items.length === 0 ? 0 : (prev.selectedIndex - 1 + items.length) % items.length,
            }));
            return true;
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            setSlashState((prev) => ({ ...prev, open: false }));
            return true;
          }
          if (event.key === 'Enter') {
            const chosen = items[slashRef.current.selectedIndex];
            if (chosen && editorRef.current) {
              event.preventDefault();
              executeSlashCommand(editorRef.current, chosen, {
                from: slashRef.current.from,
                to: slashRef.current.to,
              });
              return true;
            }
          }
          void view;
          return false;
        },
        handlePaste: (_view, event) => {
          const files = event.clipboardData?.files;
          if (!files || files.length === 0) return false;
          const imageFile = Array.from(files).find((f) => f.type.startsWith('image/'));
          if (!imageFile) return false;
          event.preventDefault();
          void handleImageFile(imageFile);
          return true;
        },
        handleDrop: (_view, event) => {
          const files = event.dataTransfer?.files;
          if (!files || files.length === 0) return false;
          const imageFile = Array.from(files).find((f) => f.type.startsWith('image/'));
          if (!imageFile) return false;
          event.preventDefault();
          void handleImageFile(imageFile);
          return true;
        },
      },
      onSelectionUpdate: ({ editor: activeEditor }) => {
        if (!activeEditor.isEditable) {
          if (slashRef.current.open) {
            setSlashState((prev) => ({ ...prev, open: false }));
          }
          return;
        }
        const { from } = activeEditor.state.selection;
        const $from = activeEditor.state.doc.resolve(from);
        const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
        const match = /(?:^|\s)\/([^\s/]*)$/.exec(textBefore);

        if (match) {
          const query = match[1] ?? '';
          const slashPos = from - query.length - 1;
          const coords = activeEditor.view.coordsAtPos(from);
          setSlashState({
            open: true,
            query,
            from: slashPos,
            to: from,
            selectedIndex: 0,
            position: { top: coords.bottom + 6, left: coords.left },
          });
        } else if (slashRef.current.open) {
          setSlashState((prev) => ({ ...prev, open: false }));
        }
      },
    },
    [provider],
  );

  const editorRef = useRef<Editor | null>(null);
  editorRef.current = editor;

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
          {followingClientId !== null && (
            <button
              type="button"
              data-testid="following-pill"
              onClick={() => setFollowingClientId(null)}
              className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300"
            >
              <Eye className="h-3 w-3" />
              <span>
                Following{' '}
                {onlineUsers.find((u) => u.clientId === followingClientId)?.name ?? 'user'}
              </span>
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div data-testid="online-users" className="flex items-center gap-1.5">
            {onlineUsers.map((u) => {
              const isSelf = u.clientId === provider.awareness.clientID;
              const isFollowing = followingClientId === u.clientId;
              return (
                <button
                  key={u.clientId}
                  type="button"
                  disabled={isSelf}
                  onClick={() => {
                    if (isSelf) return;
                    if (isFollowing) {
                      setFollowingClientId(null);
                      return;
                    }
                    setFollowingClientId(u.clientId);
                    const state = provider.awareness.getStates().get(u.clientId) as
                      Record<string, unknown> | undefined;
                    if (editor) {
                      const pos = resolveCollaboratorCursorPos(editor, state);
                      if (pos !== null) {
                        scrollEditorToPos(editor, pos);
                      }
                    }
                  }}
                  title={
                    isSelf
                      ? `${u.name} (you)`
                      : isFollowing
                        ? `Stop following ${u.name}`
                        : `Click to follow ${u.name}`
                  }
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition ${
                    isFollowing
                      ? 'border-blue-500 bg-blue-50 text-blue-700 ring-2 ring-blue-400/40 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 disabled:cursor-default disabled:hover:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: u.color }} />
                  <span className="max-w-[90px] truncate">{u.name}</span>
                </button>
              );
            })}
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
            onClick={() => {
              if (!editor) return;
              const md = proseMirrorJsonToMarkdown(
                editor.getJSON() as unknown as ProseMirrorNodeJson,
                title,
              );
              const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = sanitizeMarkdownFilename(title);
              a.click();
              URL.revokeObjectURL(url);
              notify('Exported Markdown', 'success');
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            Export MD
          </button>

          <button
            type="button"
            onClick={() => {
              setHistoryOpen(false);
              setCommentsOpen((prev) => !prev);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Comments
          </button>

          <button
            type="button"
            onClick={() => {
              setCommentsOpen(false);
              setHistoryOpen(true);
            }}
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

      <EditorToolbar
        editor={editor}
        readOnly={!canEdit}
        onUploadImageClick={() => fileInputRef.current?.click()}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleImageFile(file);
          e.target.value = '';
        }}
      />
      {uploadProgress !== null && (
        <div className="border-b border-slate-200 bg-slate-50 px-6 py-1.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          Uploading image... {uploadProgress}%
        </div>
      )}

      <div
        className="mx-auto w-full max-w-3xl flex-1 px-6 py-8"
        onMouseDown={() => {
          if (followingClientId !== null) {
            setFollowingClientId(null);
          }
        }}
      >
        <h1 className="mb-6 text-3xl font-bold tracking-tight">{title}</h1>
        <EditorContent editor={editor} className="collab-editor min-h-[360px] focus:outline-none" />
      </div>

      {slashState.open && editor && (
        <SlashMenu
          items={filteredSlashItems}
          selectedIndex={slashState.selectedIndex}
          position={slashState.position}
          onSelect={(item) =>
            executeSlashCommand(editor, item, { from: slashState.from, to: slashState.to })
          }
        />
      )}

      <CommentsSidebar
        docId={docId}
        editor={editor}
        canComment={canComment}
        open={commentsOpen}
        onOpenChange={setCommentsOpen}
        refreshSignal={commentRefreshSignal}
        onCommentsLoaded={(list) => {
          commentsRef.current = list;
          if (editor) {
            // Trigger ProseMirror decoration recalculation when comments arrive
            editor.view.dispatch(editor.state.tr.setMeta('commentHighlightRefresh', true));
          }
        }}
      />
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
