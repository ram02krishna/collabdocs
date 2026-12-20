'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Editor } from '@tiptap/react';
import { Check, MessageSquare, RotateCcw, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api, ApiClientError, type ApiComment } from '@/lib/api';
import {
  captureSelectionAnchor,
  resolveCommentAnchorRange,
} from '@/lib/collab/extensions/commentHighlight';
import { Avatar, Button, IconButton } from './ui';
import { cn, timeAgo } from '@/lib/cn';
import { useToast } from './ToastProvider';

interface CommentsSidebarProps {
  docId: string;
  editor: Editor | null;
  canComment: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCommentsLoaded?: (comments: ApiComment[]) => void;
  refreshSignal: number;
}

export function CommentsSidebar({
  docId,
  editor,
  canComment,
  open,
  onOpenChange,
  onCommentsLoaded,
  refreshSignal,
}: CommentsSidebarProps) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [body, setBody] = useState('');
  const [filter, setFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');

  const { data: commentsData, isLoading } = useQuery({
    queryKey: ['comments', docId],
    queryFn: async () => (await api.listComments(docId)).comments,
    // Updates are pushed over the WebSocket (comment_updated); this is only a slow safety net.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    if (refreshSignal > 0) {
      void queryClient.invalidateQueries({ queryKey: ['comments', docId] });
    }
  }, [refreshSignal, docId, queryClient]);

  useEffect(() => {
    if (commentsData) {
      onCommentsLoaded?.(commentsData);
    }
  }, [commentsData, onCommentsLoaded]);

  const createMutation = useMutation({
    mutationFn: (input: { body: string; parentId?: string | null }) => {
      const anchor = !input.parentId && editor ? captureSelectionAnchor(editor) : null;
      return api.createComment(docId, {
        body: input.body,
        parentId: input.parentId ?? null,
        anchor,
      });
    },
    onSuccess: (_res, vars) => {
      if (vars.parentId) {
        setReplyTargetId(null);
        setReplyBody('');
      } else {
        setBody('');
      }
      void queryClient.invalidateQueries({ queryKey: ['comments', docId] });
      notify('Comment added', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiClientError ? err.message : 'Failed to add comment', 'error');
    },
  });

  const resolveMutation = useMutation({
    mutationFn: (commentId: string) => api.resolveComment(docId, commentId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['comments', docId] });
    },
    onError: (err) => {
      notify(err instanceof ApiClientError ? err.message : 'Failed to update comment', 'error');
    },
  });

  const threads = useMemo(() => {
    const all = commentsData ?? [];
    const roots = all.filter((c) => !c.parentId);
    const repliesByParent = new Map<string, ApiComment[]>();
    for (const c of all) {
      if (c.parentId) {
        const list = repliesByParent.get(c.parentId) ?? [];
        list.push(c);
        repliesByParent.set(c.parentId, list);
      }
    }
    return roots.map((root) => ({
      root,
      replies: repliesByParent.get(root.id) ?? [],
    }));
  }, [commentsData]);

  const counts = useMemo(() => {
    let openCount = 0;
    let resolvedCount = 0;
    for (const t of threads) {
      if (t.root.resolvedAt) resolvedCount += 1;
      else openCount += 1;
    }
    return { open: openCount, resolved: resolvedCount, all: threads.length };
  }, [threads]);

  const visibleThreads = useMemo(() => {
    if (filter === 'open') return threads.filter((t) => !t.root.resolvedAt);
    if (filter === 'resolved') return threads.filter((t) => Boolean(t.root.resolvedAt));
    return threads;
  }, [threads, filter]);

  if (!open) return null;

  return (
    <aside
      aria-label="Comments"
      data-testid="comments-sidebar"
      className="fixed bottom-0 right-0 top-14 z-30 flex w-full max-w-xs animate-slide-in-right flex-col border-l border-line bg-surface shadow-pop"
    >
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
        <div className="flex items-center gap-2 font-semibold">
          <MessageSquare className="h-4 w-4 text-brand-ink" />
          <span>Comments</span>
          <span className="rounded-full bg-subtle px-2 py-0.5 text-xs font-medium text-muted">
            {threads.length}
          </span>
        </div>
        <IconButton label="Close comments" onClick={() => onOpenChange(false)}>
          <X className="h-4 w-4" />
        </IconButton>
      </div>

      {canComment && (
        <form
          className="space-y-2 border-b border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!body.trim()) return;
            createMutation.mutate({ body: body.trim() });
          }}
        >
          <textarea
            rows={3}
            placeholder="Select text in the document, then write a comment…"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && body.trim()) {
                e.preventDefault();
                createMutation.mutate({ body: body.trim() });
              }
            }}
            className="w-full resize-none rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm shadow-card placeholder:text-faint focus:border-brand focus:shadow-ring focus:outline-none"
          />
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-muted">Ctrl + Enter to send</span>
            <Button
              type="submit"
              size="sm"
              variant="primary"
              loading={createMutation.isPending}
              disabled={!body.trim()}
            >
              Comment
            </Button>
          </div>
        </form>
      )}

      {threads.length > 0 ? (
        <div
          role="tablist"
          aria-label="Filter comments"
          className="flex items-center gap-1 border-b border-line px-3 py-2"
        >
          {(
            [
              ['open', 'Open', counts.open],
              ['resolved', 'Resolved', counts.resolved],
              ['all', 'All', counts.all],
            ] as const
          ).map(([key, label, count]) => {
            const active = filter === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(key)}
                className={cn(
                  'inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition',
                  active
                    ? 'bg-brand-soft text-brand-ink'
                    : 'text-muted hover:bg-subtle hover:text-fg',
                )}
              >
                <span>{label}</span>
                <span className="text-[10px] opacity-75">{count}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {isLoading ? (
          <div className="space-y-3">
            <div className="h-24 animate-pulse rounded-xl bg-subtle" />
            <div className="h-24 animate-pulse rounded-xl bg-subtle" />
          </div>
        ) : visibleThreads.length > 0 ? (
          visibleThreads.map(({ root, replies }) => {
            const liveRange =
              editor && root.anchor ? resolveCommentAnchorRange(editor, root.anchor) : null;
            const anchorText = liveRange?.text ?? root.anchor?.quote ?? null;

            return (
              <div
                key={root.id}
                data-testid={`comment-thread-${root.id}`}
                className={cn(
                  'rounded-2xl border border-line p-3.5 text-sm transition',
                  root.resolvedAt ? 'bg-subtle/60 opacity-70' : 'bg-surface shadow-card',
                )}
              >
                {anchorText && (
                  <button
                    type="button"
                    onClick={() => {
                      if (editor && liveRange)
                        editor.chain().focus().setTextSelection(liveRange).run();
                    }}
                    data-testid="comment-anchor-text"
                    className="mb-2.5 block w-full truncate border-l-2 border-warn pl-2 text-left text-xs italic text-muted hover:text-fg"
                  >
                    &ldquo;{anchorText}&rdquo;
                  </button>
                )}

                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Avatar name={root.authorName ?? 'Collaborator'} size="sm" />
                    <div className="min-w-0 leading-tight">
                      <div className="truncate text-sm font-medium">
                        {root.authorName ?? 'Collaborator'}
                      </div>
                      <time className="text-[11px] text-muted" dateTime={root.createdAt}>
                        {timeAgo(root.createdAt)}
                      </time>
                    </div>
                  </div>
                  {canComment && (
                    <button
                      type="button"
                      aria-label={root.resolvedAt ? 'Reopen comment' : 'Resolve comment'}
                      onClick={() => resolveMutation.mutate(root.id)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:bg-subtle hover:text-fg"
                    >
                      {root.resolvedAt ? (
                        <>
                          <RotateCcw className="h-3 w-3" /> Reopen
                        </>
                      ) : (
                        <>
                          <Check className="h-3 w-3" /> Resolve
                        </>
                      )}
                    </button>
                  )}
                </div>

                <p className="mt-2 whitespace-pre-wrap break-words">{root.body}</p>

                {replies.length > 0 && (
                  <div className="mt-3 space-y-2.5 border-l-2 border-line pl-3">
                    {replies.map((rep) => (
                      <div key={rep.id} className="text-xs">
                        <span className="font-semibold">{rep.authorName ?? 'Collaborator'}</span>
                        <span className="ml-1.5 text-muted">{timeAgo(rep.createdAt)}</span>
                        <p className="mt-0.5 whitespace-pre-wrap break-words text-fg/90">
                          {rep.body}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {canComment && !root.resolvedAt && (
                  <div className="mt-3">
                    {replyTargetId === root.id ? (
                      <form
                        className="flex gap-1.5"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!replyBody.trim()) return;
                          createMutation.mutate({ body: replyBody.trim(), parentId: root.id });
                        }}
                      >
                        <input
                          type="text"
                          autoFocus
                          placeholder="Write a reply…"
                          value={replyBody}
                          onChange={(e) => setReplyBody(e.target.value)}
                          className="h-8 min-w-0 flex-1 rounded-[10px] border border-line-strong bg-surface px-2.5 text-xs focus:border-brand focus:shadow-ring focus:outline-none"
                        />
                        <Button
                          type="submit"
                          size="sm"
                          variant="primary"
                          disabled={!replyBody.trim()}
                        >
                          Send
                        </Button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setReplyTargetId(root.id)}
                        className="text-xs font-semibold text-brand-ink hover:underline"
                      >
                        Reply
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        ) : (
          <div className="flex flex-col items-center px-6 py-14 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft text-brand-ink">
              <MessageSquare className="h-5 w-5" />
            </div>
            <p className="text-sm font-medium">
              {threads.length === 0
                ? 'No comments yet'
                : filter === 'resolved'
                  ? 'No resolved comments'
                  : 'All caught up!'}
            </p>
            <p className="mt-1 text-xs text-muted">
              {threads.length === 0
                ? 'Select some text and start a conversation.'
                : filter === 'resolved'
                  ? 'Resolved threads will appear here.'
                  : 'No open comments right now.'}
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
