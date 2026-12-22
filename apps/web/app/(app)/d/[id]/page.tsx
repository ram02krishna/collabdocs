'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronRight, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { useShellFocus } from '@/components/AppShell';
import { TopBarPortal } from '@/components/TopBar';
import { Badge, Button } from '@/components/ui';
import { canEditRole, useWorkspace } from '@/components/WorkspaceProvider';
import { api, ApiClientError } from '@/lib/api';

// Loaded on demand: a text document never downloads the canvas code (and vice versa).
// Both use browser-only APIs (IndexedDB, WebSocket), so they are client-rendered.
const EditorLoading = () => (
  <div
    className="mx-auto mt-10 h-96 max-w-3xl animate-pulse rounded-3xl bg-subtle"
    aria-busy="true"
  />
);
const CanvasLoading = () => (
  <div className="absolute inset-0 animate-pulse bg-subtle" aria-busy="true" />
);
const CollaborativeEditor = dynamic(
  () => import('@/components/CollaborativeEditor').then((m) => m.CollaborativeEditor),
  { ssr: false, loading: EditorLoading },
);
const CollaborativeCanvas = dynamic(
  () => import('@/components/CollaborativeCanvas').then((m) => m.CollaborativeCanvas),
  { ssr: false, loading: CanvasLoading },
);

/** Click-to-rename title that lives in the top navigation (used for canvases). */
function NavTitle({
  docId,
  title,
  onRenamed,
}: {
  docId: string;
  title: string;
  onRenamed: () => void;
}) {
  const { renameDocument } = useWorkspace();
  const [value, setValue] = useState(title);
  useEffect(() => setValue(title), [title]);

  async function commit() {
    const next = value.trim();
    if (!next || next === title) {
      setValue(title);
      return;
    }
    try {
      await renameDocument(docId, next);
      onRenamed();
    } catch {
      setValue(title); // the provider already showed a toast
    }
  }

  return (
    <input
      value={value}
      maxLength={200}
      aria-label="Canvas title"
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setValue(title);
          e.currentTarget.blur();
        }
      }}
      size={Math.min(40, Math.max(8, value.length + 1))}
      className="h-8 min-w-0 max-w-[40vw] truncate rounded-lg bg-transparent px-2 text-sm font-semibold transition-colors hover:bg-subtle focus:bg-surface focus:shadow-ring focus:outline-none"
    />
  );
}

export default function DocumentEditorPage() {
  const params = useParams<{ id: string }>();
  const docId = params.id;
  const { user } = useAuth();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['document', docId],
    queryFn: () => api.getDocument(docId),
    enabled: Boolean(docId && user),
    // Permission errors will not fix themselves; do not hammer the API.
    retry: (count, err) => !(err instanceof ApiClientError && err.status < 500) && count < 2,
  });

  const isCanvas = data?.document.type === 'canvas';
  // The canvas wants the whole window: the sidebar tucks behind the menu button while it is open.
  useShellFocus(isCanvas);

  return (
    <>
      {data ? (
        <TopBarPortal>
          <div className="flex min-w-0 items-center gap-1 text-sm">
            <ChevronRight className="h-4 w-4 shrink-0 text-faint" aria-hidden />
            {isCanvas && canEditRole(data.role) ? (
              <NavTitle
                docId={data.document.id}
                title={data.document.title}
                onRenamed={() => void refetch()}
              />
            ) : (
              <span className="truncate px-1 font-semibold">{data.document.title}</span>
            )}
            <Badge
              tone={data.role === 'owner' ? 'brand' : 'neutral'}
              className="ml-1 hidden sm:inline-flex"
            >
              {data.role}
            </Badge>
          </div>
        </TopBarPortal>
      ) : null}

      {isLoading ? (
        <div className="mx-auto max-w-3xl space-y-4 p-8" aria-busy="true">
          <div className="h-10 w-2/3 animate-pulse rounded-xl bg-subtle" />
          <div className="h-4 w-full animate-pulse rounded bg-subtle" />
          <div className="h-4 w-5/6 animate-pulse rounded bg-subtle" />
          <div className="h-4 w-4/6 animate-pulse rounded bg-subtle" />
        </div>
      ) : error ? (
        <div className="mx-auto flex max-w-md animate-fade-in flex-col items-center px-6 py-24 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-danger-soft text-danger">
            <TriangleAlert className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-semibold">Unable to open this document</h1>
          <p className="mt-1 text-sm text-muted">
            {error instanceof ApiClientError
              ? error.message
              : 'Something went wrong while loading it.'}
          </p>
          <div className="mt-5 flex gap-2">
            <Button onClick={() => void refetch()}>Try again</Button>
            <Link
              href="/home"
              className="inline-flex h-9 items-center rounded-[10px] px-3.5 text-sm font-medium text-muted hover:bg-subtle hover:text-fg"
            >
              Go home
            </Link>
          </div>
        </div>
      ) : data && user ? (
        data.document.type === 'canvas' ? (
          <CollaborativeCanvas
            docId={data.document.id}
            title={data.document.title}
            role={data.role}
            user={{ id: user.id, name: user.name }}
          />
        ) : (
          <CollaborativeEditor
            docId={data.document.id}
            title={data.document.title}
            role={data.role}
            user={{ id: user.id, name: user.name }}
          />
        )
      ) : null}
    </>
  );
}
