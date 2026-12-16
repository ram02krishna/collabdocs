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
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');

  const { data: commentsData, isLoading } = useQuery({
    queryKey: ['comments', docId],
    queryFn: async () => (await api.listComments(docId)).comments,
    refetchInterval: 5000,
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

  if (!open) return null;

  return (
    <aside
      aria-label="Comments"
      data-testid="comments-sidebar"
      className="fixed inset-y-0 right-0 z-30 flex w-96 max-w-full flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-950"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div className="flex items-center gap-2 font-semibold">
          <MessageSquare className="h-4 w-4" />
          <span>Comments ({threads.length})</span>
        </div>
        <button
          type="button"
          aria-label="Close comments"
          onClick={() => onOpenChange(false)}
          className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {canComment && (
        <form
          className="space-y-2 border-b border-slate-200 p-3 dark:border-slate-800"
          onSubmit={(e) => {
            e.preventDefault();
            if (!body.trim()) return;
            createMutation.mutate({ body: body.trim() });
          }}
        >
          <textarea
            rows={2}
            placeholder="Select text in the editor and write a comment..."
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-slate-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={createMutation.isPending || !body.trim()}
              className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
            >
              Add comment
            </button>
          </div>
        </form>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {isLoading ? (
          <div className="h-20 animate-pulse rounded bg-slate-100 dark:bg-slate-900" />
        ) : threads.length > 0 ? (
          threads.map(({ root, replies }) => {
            const liveRange =
              editor && root.anchor ? resolveCommentAnchorRange(editor, root.anchor) : null;
            const anchorText = liveRange?.text ?? root.anchor?.quote ?? null;

            return (
              <div
                key={root.id}
                data-testid={`comment-thread-${root.id}`}
                className={`rounded-lg border p-3 text-sm ${
                  root.resolvedAt
                    ? 'border-slate-200 bg-slate-50/70 opacity-70 dark:border-slate-800 dark:bg-slate-900/40'
                    : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                }`}
              >
                {anchorText && (
                  <button
                    type="button"
                    onClick={() => {
                      if (editor && liveRange) {
                        editor.chain().focus().setTextSelection(liveRange).run();
                      }
                    }}
                    data-testid="comment-anchor-text"
                    className="mb-2 block w-full truncate border-l-2 border-amber-400 pl-2 text-left text-xs italic text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    &ldquo;{anchorText}&rdquo;
                  </button>
                )}

                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-medium">{root.authorName ?? 'Collaborator'}</span>
                    <span className="ml-2 text-xs text-slate-400">
                      {new Date(root.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                  {canComment && (
                    <button
                      type="button"
                      aria-label={root.resolvedAt ? 'Reopen comment' : 'Resolve comment'}
                      onClick={() => resolveMutation.mutate(root.id)}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {root.resolvedAt ? (
                        <>
                          <RotateCcw className="h-3 w-3" />
                          Reopen
                        </>
                      ) : (
                        <>
                          <Check className="h-3 w-3" />
                          Resolve
                        </>
                      )}
                    </button>
                  )}
                </div>

                <p className="mt-1 whitespace-pre-wrap text-slate-800 dark:text-slate-200">
                  {root.body}
                </p>

                {replies.length > 0 && (
                  <div className="mt-2.5 space-y-2 border-l-2 border-slate-200 pl-2.5 dark:border-slate-700">
                    {replies.map((rep) => (
                      <div key={rep.id} className="text-xs">
                        <span className="font-medium">{rep.authorName ?? 'Collaborator'}: </span>
                        <span className="text-slate-700 dark:text-slate-300">{rep.body}</span>
                      </div>
                    ))}
                  </div>
                )}

                {canComment && !root.resolvedAt && (
                  <div className="mt-2">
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
                          placeholder="Reply..."
                          value={replyBody}
                          onChange={(e) => setReplyBody(e.target.value)}
                          className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                        />
                        <button
                          type="submit"
                          className="rounded bg-slate-900 px-2 py-1 text-xs text-white dark:bg-slate-100 dark:text-slate-900"
                        >
                          Send
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setReplyTargetId(root.id)}
                        className="text-xs text-slate-500 hover:underline"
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
          <p className="py-8 text-center text-xs text-slate-500">No comments yet.</p>
        )}
      </div>
    </aside>
  );
}
