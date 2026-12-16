'use client';

import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

function CollabImageNodeView({ node, extension }: NodeViewProps) {
  const objectKey = node.attrs.objectKey as string | null;
  const alt = (node.attrs.alt as string | undefined) ?? 'Uploaded image';
  const uploading = Boolean(node.attrs.uploading);
  const docId = (extension.options as { docId?: string }).docId ?? '';

  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!objectKey || !docId || uploading) return;

    api
      .resolveUploadUrl(docId, objectKey)
      .then((res) => {
        if (!cancelled) {
          setResolvedUrl(res.url);
          setError(false);
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });

    return () => {
      cancelled = true;
    };
  }, [docId, objectKey, uploading]);

  return (
    <NodeViewWrapper className="my-4">
      {uploading ? (
        <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900">
          Uploading image...
        </div>
      ) : error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600 dark:border-red-900 dark:bg-red-950/40">
          Failed to load image ({objectKey})
        </div>
      ) : resolvedUrl ? (
        <img
          src={resolvedUrl}
          alt={alt}
          className="max-h-[480px] rounded-lg border border-slate-200 object-contain dark:border-slate-800"
        />
      ) : (
        <div className="h-40 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-900" />
      )}
    </NodeViewWrapper>
  );
}

export const CollabImage = Node.create<{ docId: string }>({
  name: 'collabImage',
  group: 'block',
  atom: true,
  draggable: true,

  addOptions() {
    return {
      docId: '',
    };
  },

  addAttributes() {
    return {
      objectKey: { default: null },
      alt: { default: '' },
      uploading: { default: false },
      uploadId: { default: null },
    };
  },

  parseHTML() {
    return [{ tag: 'img[data-object-key]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'img',
      mergeAttributes(HTMLAttributes, {
        'data-object-key': HTMLAttributes.objectKey ?? '',
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CollabImageNodeView);
  },
});
