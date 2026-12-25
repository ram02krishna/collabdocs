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
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  MoreHorizontal,
  Cloud,
  CloudOff,
  Copy,
  Download,
  Eye,
  FileText,
  History,
  ListTree,
  Loader2,
  MessageSquare,
  Printer,
  Share2,
  ShieldAlert,
  X,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { registerDocumentPrint } from '@/lib/collab/print';
import { WS_CLOSE_CODE, canCommentRole, canEditRole, type Role } from '@collabdocs/shared';
import { Callout } from '@/lib/collab/extensions/callout';
import { CodeBlockWithLang } from '@/lib/collab/extensions/codeBlockWithLang';
import { CollabImage } from '@/lib/collab/extensions/collabImage';
import { CommentHighlightExtension } from '@/lib/collab/extensions/commentHighlight';
import {
  HighlightColorMark,
  TextColorMark,
  UnderlineMark,
} from '@/lib/collab/extensions/notionMarks';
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
import { cn } from '@/lib/cn';
import { CommentsSidebar } from './CommentsSidebar';
import { EditorToolbar } from './EditorToolbar';
import { HistoryDrawer } from './HistoryDrawer';
import { OutlineSidebar } from './OutlineSidebar';
import { ShareDialog } from './ShareDialog';
import { SlashMenu } from './SlashMenu';
import { SummaryDialog } from './SummaryDialog';
import { WritingAssistant } from './WritingAssistant';
import { useToast } from './ToastProvider';
import { TopBarActionsPortal } from './TopBar';
import { Avatar, Button, IconButton, Menu, MenuContent, MenuItem, MenuTrigger } from './ui';
import { useWorkspace } from './WorkspaceProvider';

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

/**
 * Owns the provider's lifecycle. It is created in an effect (not during render) so React
 * StrictMode's simulated unmount/remount cannot leave the editor bound to a destroyed provider.
 */
export function CollaborativeEditor(props: CollaborativeEditorProps) {
  const { docId, user } = props;
  const [provider, setProvider] = useState<CollabProvider | null>(null);

  useEffect(() => {
    const created = new CollabProvider({ docId, user: { id: user.id, name: user.name } });
    setProvider(created);
    return () => {
      created.destroy();
      setProvider((current) => (current === created ? null : current));
    };
  }, [docId, user.id, user.name]);

  if (!provider) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-8" aria-busy="true">
        <div className="h-9 w-2/3 animate-pulse rounded-lg bg-subtle" />
        <div className="h-4 w-full animate-pulse rounded bg-subtle" />
        <div className="h-4 w-5/6 animate-pulse rounded bg-subtle" />
      </div>
    );
  }

  return <EditorSession key={provider.doc.guid} provider={provider} {...props} />;
}

function EditorSession({
  provider,
  docId,
  title,
  role,
  user,
}: CollaborativeEditorProps & { provider: CollabProvider }) {
  const { notify } = useToast();
  const [effectiveRole, setEffectiveRole] = useState<Role>(role);
  const [revokedReason, setRevokedReason] = useState<string | null>(null);
  // A deleted/revoked document must not stay editable: edits could never sync.
  const canEdit = canEditRole(effectiveRole) && revokedReason === null;
  const canComment = canCommentRole(effectiveRole) && revokedReason === null;

  useEffect(() => {
    setEffectiveRole(role);
  }, [role]);

  const [status, setStatus] = useState<CollabStatus>(provider.status);
  const [localSaved, setLocalSaved] = useState<boolean>(provider.localSaved);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [followingClientId, setFollowingClientId] = useState<number | null>(null);
  const onlineSignatureRef = useRef('');
  const followingClientIdRef = useRef<number | null>(null);
  followingClientIdRef.current = followingClientId;
  const [historyOpen, setHistoryOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [commentRefreshSignal, setCommentRefreshSignal] = useState(0);
  const commentsRef = useRef<ApiComment[]>([]);
  const [shareOpen, setShareOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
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
      // Awareness fires on every remote cursor move; only re-render when the roster changed.
      const signature = users.map((u) => `${u.clientId}:${u.id}:${u.name}:${u.color}`).join('|');
      if (signature !== onlineSignatureRef.current) {
        onlineSignatureRef.current = signature;
        setOnlineUsers(users);
      }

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
      provider.disconnect();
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
        case 'calloutWarn':
          activeEditor
            .chain()
            .focus()
            .insertContent({
              type: 'callout',
              attrs: { tone: 'warn' },
              content: [{ type: 'paragraph' }],
            })
            .run();
          break;
        case 'calloutSuccess':
          activeEditor
            .chain()
            .focus()
            .insertContent({
              type: 'callout',
              attrs: { tone: 'success' },
              content: [{ type: 'paragraph' }],
            })
            .run();
          break;
        case 'calloutDanger':
          activeEditor
            .chain()
            .focus()
            .insertContent({
              type: 'callout',
              attrs: { tone: 'danger' },
              content: [{ type: 'paragraph' }],
            })
            .run();
          break;
        case 'clearFormatting':
          activeEditor.chain().focus().unsetAllMarks().clearNodes().run();
          break;
        case 'deleteBlock': {
          const { $from } = activeEditor.state.selection;
          if ($from.depth >= 1) {
            activeEditor
              .chain()
              .focus()
              .deleteRange({ from: $from.before(1), to: $from.after(1) })
              .run();
          }
          break;
        }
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
        UnderlineMark,
        TextColorMark,
        HighlightColorMark,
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

  const titleRef = useRef(title);
  titleRef.current = title;
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    return registerDocumentPrint(editor.view.dom, () => titleRef.current);
  }, [editor]);

  useEffect(() => {
    if (editor) {
      editor.setEditable(canEdit);
    }
  }, [editor, canEdit]);

  // Stable identity: this runs inside CommentsSidebar's effect, and a new function on every render
  // (e.g. each awareness update) would re-dispatch a ProseMirror transaction every time.
  const handleCommentsLoaded = useCallback((list: ApiComment[]) => {
    commentsRef.current = list;
    const active = editorRef.current;
    if (active && !active.isDestroyed) {
      // Trigger ProseMirror decoration recalculation when comments arrive
      active.view.dispatch(active.state.tr.setMeta('commentHighlightRefresh', true));
    }
  }, []);

  const copyMarkdown = useCallback(async () => {
    const active = editorRef.current;
    if (!active) return;
    const md = proseMirrorJsonToMarkdown(active.getJSON() as unknown as ProseMirrorNodeJson, title);
    try {
      await navigator.clipboard.writeText(md);
      notify('Copied Markdown to clipboard', 'success');
    } catch {
      notify('Could not access clipboard', 'error');
    }
  }, [notify, title]);

  const exportMarkdown = useCallback(() => {
    const active = editorRef.current;
    if (!active) return;
    const md = proseMirrorJsonToMarkdown(active.getJSON() as unknown as ProseMirrorNodeJson, title);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = sanitizeMarkdownFilename(title);
    a.click();
    URL.revokeObjectURL(url);
    notify('Exported Markdown', 'success');
  }, [notify, title]);

  const statusMeta =
    status === 'synced'
      ? { label: 'Synced', Icon: Cloud, tone: 'bg-success-soft text-success' }
      : status === 'connecting'
        ? { label: 'Connecting', Icon: Loader2, tone: 'bg-warn-soft text-warn' }
        : { label: 'Offline', Icon: CloudOff, tone: 'bg-subtle text-muted' };

  return (
    <div className="flex min-h-full flex-col">
      <TopBarActionsPortal>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs">
            <span
              data-testid="sync-status"
              title={localSaved ? `${statusMeta.label} · Saved locally` : statusMeta.label}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 font-semibold transition-colors duration-200',
                statusMeta.tone,
              )}
            >
              <statusMeta.Icon
                className={cn('h-3.5 w-3.5 shrink-0', status === 'connecting' && 'animate-spin')}
                aria-hidden
              />
              <span className="max-2xl:sr-only">{statusMeta.label}</span>
            </span>
            {followingClientId !== null && (
              <button
                type="button"
                data-testid="following-pill"
                onClick={() => setFollowingClientId(null)}
                className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2.5 py-1 font-semibold text-brand-ink hover:brightness-95"
              >
                <Eye className="h-3 w-3" />
                <span className="max-sm:hidden">
                  Following{' '}
                  {onlineUsers.find((u) => u.clientId === followingClientId)?.name ?? 'user'}
                </span>
                <X className="h-3 w-3" />
              </button>
            )}
            {!canEdit && revokedReason === null && (
              <span className="hidden rounded-full bg-warn-soft px-2.5 py-1 font-semibold text-warn sm:inline">
                View only
                <span className="sr-only"> ({effectiveRole})</span>
              </span>
            )}
          </div>

          <div data-testid="online-users" className="flex items-center -space-x-1.5">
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
                      if (pos !== null) scrollEditorToPos(editor, pos);
                    }
                  }}
                  title={
                    isSelf
                      ? `${u.name} (you)`
                      : isFollowing
                        ? `Stop following ${u.name}`
                        : `Click to follow ${u.name}`
                  }
                  aria-label={isSelf ? `${u.name} (you)` : `Follow ${u.name}`}
                  className={cn(
                    'rounded-full hover:z-10 disabled:cursor-default',
                    isFollowing && 'z-10 ring-2 ring-brand',
                  )}
                >
                  <Avatar name={u.name} color={u.color} size="sm" />
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-0.5">
            <Menu>
              <MenuTrigger asChild>
                <IconButton label="Export document">
                  <Download className="h-4 w-4" />
                </IconButton>
              </MenuTrigger>
              <MenuContent align="end">
                <MenuItem icon={<FileText className="h-4 w-4" />} onSelect={exportMarkdown}>
                  Download Markdown
                </MenuItem>
                <MenuItem icon={<Copy className="h-4 w-4" />} onSelect={() => void copyMarkdown()}>
                  Copy Markdown
                </MenuItem>
                <MenuItem icon={<Printer className="h-4 w-4" />} onSelect={() => window.print()}>
                  Print / Save as PDF
                </MenuItem>
              </MenuContent>
            </Menu>
            <div className="flex items-center gap-0.5 max-md:hidden">
              {canEdit ? (
                <IconButton label="Edit selection with AI" onClick={() => setAssistantOpen(true)}>
                  <Wand2 className="h-4 w-4" />
                </IconButton>
              ) : null}
              <IconButton label="Summarize with AI" onClick={() => setSummaryOpen(true)}>
                <Sparkles className="h-4 w-4" />
              </IconButton>
              <IconButton
                label="Outline"
                active={outlineOpen}
                onClick={() => {
                  setCommentsOpen(false);
                  setHistoryOpen(false);
                  setOutlineOpen((prev) => !prev);
                }}
              >
                <ListTree className="h-4 w-4" />
              </IconButton>
              <IconButton
                label="Comments"
                active={commentsOpen}
                onClick={() => {
                  setHistoryOpen(false);
                  setOutlineOpen(false);
                  setCommentsOpen((prev) => !prev);
                }}
              >
                <MessageSquare className="h-4 w-4" />
              </IconButton>
              <IconButton
                label="History"
                active={historyOpen}
                onClick={() => {
                  setCommentsOpen(false);
                  setOutlineOpen(false);
                  setHistoryOpen((prev) => !prev);
                }}
              >
                <History className="h-4 w-4" />
              </IconButton>
            </div>
            <Menu>
              <MenuTrigger asChild>
                <IconButton label="More actions" className="md:hidden">
                  <MoreHorizontal className="h-4 w-4" />
                </IconButton>
              </MenuTrigger>
              <MenuContent align="end">
                {canEdit ? (
                  <MenuItem
                    icon={<Wand2 className="h-4 w-4" />}
                    onSelect={() => setAssistantOpen(true)}
                  >
                    Edit selection with AI
                  </MenuItem>
                ) : null}
                <MenuItem
                  icon={<Sparkles className="h-4 w-4" />}
                  onSelect={() => setSummaryOpen(true)}
                >
                  Summarize with AI
                </MenuItem>
                <MenuItem
                  icon={<ListTree className="h-4 w-4" />}
                  onSelect={() => {
                    setOutlineOpen(true);
                    setCommentsOpen(false);
                    setHistoryOpen(false);
                  }}
                >
                  Outline
                </MenuItem>
                <MenuItem
                  icon={<MessageSquare className="h-4 w-4" />}
                  onSelect={() => {
                    setOutlineOpen(false);
                    setCommentsOpen(true);
                    setHistoryOpen(false);
                  }}
                >
                  Comments
                </MenuItem>
                <MenuItem
                  icon={<History className="h-4 w-4" />}
                  onSelect={() => {
                    setOutlineOpen(false);
                    setCommentsOpen(false);
                    setHistoryOpen(true);
                  }}
                >
                  History
                </MenuItem>
              </MenuContent>
            </Menu>
          </div>
          {effectiveRole === 'owner' && revokedReason === null && (
            <Button
              size="sm"
              variant="primary"
              icon={<Share2 className="h-3.5 w-3.5" />}
              onClick={() => setShareOpen(true)}
            >
              <span className="max-sm:sr-only">Share</span>
            </Button>
          )}
        </div>
      </TopBarActionsPortal>

      {revokedReason && (
        <div
          role="alert"
          data-testid="revoked-banner"
          className="mx-auto mt-3 flex items-center gap-2 rounded-2xl bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger shadow-card"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" />
          {revokedReason} The document is now read-only.
        </div>
      )}

      <div
        className={cn(
          'flex min-h-full flex-1 flex-col transition-[padding] duration-200',
          (commentsOpen || historyOpen || outlineOpen) && 'lg:pr-[320px]',
        )}
      >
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
          <div
            className="mx-auto mt-3 w-full max-w-sm rounded-2xl bg-surface px-4 py-2.5 text-xs font-medium text-muted shadow-float"
            role="status"
          >
            <div className="mb-1.5">Uploading image… {uploadProgress}%</div>
            <div className="h-1 overflow-hidden rounded-full bg-line">
              <div
                className="h-full rounded-full bg-brand transition-all"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex-1 px-3 pb-16 pt-4 sm:px-6">
          <div
            className="mx-auto min-h-[70vh] w-full max-w-[820px] animate-fade-in rounded-3xl bg-surface px-4 py-6 sm:py-14 sm:px-14 shadow-card ring-1 ring-line"
            onMouseDown={() => {
              if (followingClientId !== null) setFollowingClientId(null);
            }}
          >
            <EditableTitle docId={docId} title={title} editable={canEdit} />
            <EditorContent
              editor={editor}
              className="collab-editor min-h-[360px] focus:outline-none"
            />
          </div>
          <DocumentStats editor={editor} />
        </div>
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

      <OutlineSidebar editor={editor} open={outlineOpen} onOpenChange={setOutlineOpen} />
      <CommentsSidebar
        docId={docId}
        editor={editor}
        canComment={canComment}
        open={commentsOpen}
        onOpenChange={setCommentsOpen}
        refreshSignal={commentRefreshSignal}
        onCommentsLoaded={handleCommentsLoaded}
      />
      <HistoryDrawer
        docId={docId}
        canEdit={canEdit}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
      />
      {assistantOpen && editor ? (
        <WritingAssistant docId={docId} editor={editor} onClose={() => setAssistantOpen(false)} />
      ) : null}
      <SummaryDialog docId={docId} open={summaryOpen} onOpenChange={setSummaryOpen} />
      <ShareDialog docId={docId} open={shareOpen} onOpenChange={setShareOpen} />
    </div>
  );
}

/** Subtle Notion-style word, character, and reading-time footer. */
function DocumentStats({ editor }: { editor: Editor | null }) {
  const stats = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!e) return { words: 0, chars: 0 };
      const text = e.getText();
      const trimmed = text.trim();
      return {
        words: trimmed ? trimmed.split(/\s+/).length : 0,
        chars: text.length,
      };
    },
  });

  if (!editor || !stats) return null;
  const minutes = Math.max(1, Math.ceil(stats.words / 200));

  return (
    <div className="mx-auto mt-3 flex w-full max-w-[820px] items-center justify-end gap-3 px-2 text-xs text-faint">
      <span>{stats.words} words</span>
      <span>{stats.chars} chars</span>
      {stats.words > 0 ? <span>~{minutes} min read</span> : null}
    </div>
  );
}

/** Click-to-rename document title (editors only); mirrors the sidebar rename action. */
function EditableTitle({
  docId,
  title,
  editable,
}: {
  docId: string;
  title: string;
  editable: boolean;
}) {
  const { renameDocument } = useWorkspace();
  const [draft, setDraft] = useState(title);

  useEffect(() => {
    setDraft(title);
  }, [title]);

  async function commit() {
    const next = draft.trim();
    if (!next || next === title) {
      setDraft(title);
      return;
    }
    try {
      await renameDocument(docId, next);
    } catch {
      setDraft(title);
    }
  }

  if (!editable) {
    return (
      <h1 className="mb-6 break-words text-2xl font-bold tracking-tight sm:text-4xl">{title}</h1>
    );
  }

  return (
    <input
      value={draft}
      maxLength={200}
      aria-label="Document title"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(title);
          e.currentTarget.blur();
        }
      }}
      className="-mx-2 mb-6 w-[calc(100%+1rem)] rounded-xl bg-transparent px-2 text-2xl font-bold tracking-tight sm:text-4xl placeholder:text-faint hover:bg-subtle/70 focus:bg-subtle/70 focus:outline-none"
      placeholder="Untitled"
    />
  );
}
