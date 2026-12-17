'use client';

import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronRight,
  FileText,
  FolderPlus,
  LayoutGrid,
  LogOut,
  Pencil,
  Plus,
  Search,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiClientError, type ApiDocument } from '@/lib/api';
import { useAuth } from './AuthProvider';
import { SearchPalette } from './SearchPalette';
import { useToast } from './ToastProvider';

function buildDocumentTree(docs: ApiDocument[]) {
  const byParent = new Map<string | null, ApiDocument[]>();
  const docIds = new Set(docs.map((d) => d.id));
  for (const doc of docs) {
    const parentKey = doc.parentId && docIds.has(doc.parentId) ? doc.parentId : null;
    const list = byParent.get(parentKey) ?? [];
    list.push(doc);
    byParent.set(parentKey, list);
  }
  return byParent;
}

export function AppShell({
  children,
  topBarExtra,
}: {
  children: ReactNode;
  topBarExtra?: ReactNode;
}) {
  const { user, isLoading: authLoading, logout } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();

  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocType, setNewDocType] = useState<'doc' | 'canvas'>('doc');
  const [newDocDialogOpen, setNewDocDialogOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsDialogOpen, setNewWsDialogOpen] = useState(false);
  const [renameDoc, setRenameDoc] = useState<ApiDocument | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const { data: workspacesData, isLoading: wsLoading } = useQuery({
    queryKey: ['workspaces'],
    queryFn: async () => (await api.listWorkspaces()).workspaces,
    enabled: Boolean(user),
  });

  const activeWorkspace = useMemo(() => {
    if (!workspacesData || workspacesData.length === 0) return null;
    if (selectedWorkspaceId) {
      const found = workspacesData.find((w) => w.id === selectedWorkspaceId);
      if (found) return found;
    }
    return workspacesData[0] ?? null;
  }, [workspacesData, selectedWorkspaceId]);

  const { data: docsData, isLoading: docsLoading } = useQuery({
    queryKey: ['documents', activeWorkspace?.id ?? 'all'],
    queryFn: async () => (await api.listDocuments(activeWorkspace?.id)).documents,
    enabled: Boolean(user && activeWorkspace),
  });

  const createWorkspaceMutation = useMutation({
    mutationFn: (name: string) => api.createWorkspace({ name }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      setSelectedWorkspaceId(res.workspace.id);
      setNewWsName('');
      setNewWsDialogOpen(false);
      notify(`Created workspace "${res.workspace.name}"`, 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiClientError ? err.message : 'Failed to create workspace', 'error');
    },
  });

  const createDocMutation = useMutation({
    mutationFn: (input: { workspaceId: string; title: string; type: 'doc' | 'canvas' }) =>
      api.createDocument(input),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
      setNewDocTitle('');
      setNewDocType('doc');
      setNewDocDialogOpen(false);
      notify(`Created "${res.document.title}"`, 'success');
      router.push(`/d/${res.document.id}`);
    },
    onError: (err) => {
      notify(err instanceof ApiClientError ? err.message : 'Failed to create document', 'error');
    },
  });

  const renameDocMutation = useMutation({
    mutationFn: (input: { id: string; title: string }) =>
      api.renameDocument(input.id, { title: input.title }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
      void queryClient.invalidateQueries({ queryKey: ['document', res.document.id] });
      setRenameDoc(null);
      notify(`Renamed to "${res.document.title}"`, 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiClientError ? err.message : 'Failed to rename document', 'error');
    },
  });

  const deleteDocMutation = useMutation({
    mutationFn: (id: string) => api.deleteDocument(id),
    onSuccess: (_res, id) => {
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
      notify('Document moved to trash', 'info');
      if (pathname === `/d/${id}`) {
        router.push('/');
      }
    },
    onError: (err) => {
      notify(err instanceof ApiClientError ? err.message : 'Failed to delete document', 'error');
    },
  });

  const tree = useMemo(() => buildDocumentTree(docsData ?? []), [docsData]);

  function renderTree(parentId: string | null, depth = 0): ReactNode {
    const items = tree.get(parentId) ?? [];
    if (items.length === 0) return null;
    return (
      <ul className="space-y-0.5" role={depth === 0 ? 'tree' : 'group'}>
        {items.map((doc) => {
          const isActive = pathname === `/d/${doc.id}`;
          const childrenNodes = renderTree(doc.id, depth + 1);
          return (
            <li key={doc.id} role="treeitem" aria-selected={isActive}>
              <div
                className={`group flex items-center justify-between rounded-md px-2 py-1.5 text-sm transition ${
                  isActive
                    ? 'bg-slate-200 font-medium text-slate-900 dark:bg-slate-800 dark:text-slate-50'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900'
                }`}
                style={{ paddingLeft: `${depth * 14 + 8}px` }}
              >
                <Link
                  href={`/d/${doc.id}`}
                  className="flex min-w-0 flex-1 items-center gap-2 focus:outline-none focus-visible:underline"
                >
                  {doc.type === 'canvas' ? (
                    <LayoutGrid className="h-4 w-4 shrink-0 text-blue-500" />
                  ) : (
                    <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                  <span className="truncate">{doc.title}</span>
                </Link>
                <div className="flex shrink-0 items-center gap-1 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
                  <button
                    type="button"
                    aria-label={`Rename ${doc.title}`}
                    onClick={() => {
                      setRenameDoc(doc);
                      setRenameTitle(doc.title);
                    }}
                    className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${doc.title}`}
                    onClick={() => deleteDocMutation.mutate(doc.id)}
                    className="rounded p-1 text-slate-500 hover:bg-red-100 hover:text-red-700 dark:hover:bg-red-950 dark:hover:text-red-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              {childrenNodes}
            </li>
          );
        })}
      </ul>
    );
  }

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-sm text-slate-500">Loading workspace...</div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/50">
        <div className="flex h-14 items-center justify-between border-b border-slate-200 px-3 dark:border-slate-800">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-slate-900 text-xs font-bold text-white dark:bg-slate-100 dark:text-slate-900">
              C
            </span>
            <span>CollabDocs</span>
          </Link>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Search documents"
            title="Search (Ctrl+K)"
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Ctrl+K</span>
          </button>
        </div>

        {/* Workspace Switcher */}
        <div className="border-b border-slate-200 p-3 dark:border-slate-800">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-500">
              Workspace
            </span>
            <button
              type="button"
              onClick={() => setNewWsDialogOpen(true)}
              aria-label="New workspace"
              className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </div>
          {wsLoading ? (
            <div className="h-8 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
          ) : workspacesData && workspacesData.length > 0 ? (
            <select
              aria-label="Select workspace"
              value={activeWorkspace?.id ?? ''}
              onChange={(e) => setSelectedWorkspaceId(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-slate-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
            >
              {workspacesData.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name}
                </option>
              ))}
            </select>
          ) : (
            <div className="text-xs text-slate-500">No workspaces</div>
          )}
        </div>

        {/* Documents list */}
        <div className="flex-1 overflow-y-auto p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-500">
              Documents
            </span>
            <button
              type="button"
              disabled={!activeWorkspace}
              onClick={() => setNewDocDialogOpen(true)}
              aria-label="New document"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-200 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              New
            </button>
          </div>

          {docsLoading ? (
            <div className="space-y-2">
              <div className="h-7 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-7 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          ) : docsData && docsData.length > 0 ? (
            renderTree(null)
          ) : (
            <p className="rounded-md border border-dashed border-slate-300 p-3 text-center text-xs text-slate-500 dark:border-slate-700">
              No documents yet. Create one to start editing.
            </p>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-slate-200 px-6 dark:border-slate-800">
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Link href="/" className="hover:text-slate-900 dark:hover:text-slate-100">
              {activeWorkspace?.name ?? 'Workspace'}
            </Link>
            {pathname.startsWith('/d/') && <ChevronRight className="h-4 w-4" />}
            {topBarExtra}
          </div>

          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                aria-label="User menu"
                className="flex items-center gap-2 rounded-full border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <UserIcon className="h-4 w-4 text-slate-500" />
                <span className="max-w-[140px] truncate">{user?.name ?? 'Account'}</span>
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={6}
                className="z-40 min-w-[200px] rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900"
              >
                <div className="border-b border-slate-100 px-2.5 py-2 text-xs dark:border-slate-800">
                  <div className="font-medium text-slate-900 dark:text-slate-100">{user?.name}</div>
                  <div className="truncate text-slate-500">{user?.email}</div>
                </div>
                <DropdownMenu.Item
                  onSelect={() => void logout()}
                  className="mt-1 flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-red-600 outline-none hover:bg-red-50 focus:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50 dark:focus:bg-red-950/50"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign out</span>
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </header>

        <main className="flex-1 overflow-y-auto">{children}</main>
      </div>

      {/* Create Document Dialog */}
      <Dialog.Root open={newDocDialogOpen} onOpenChange={setNewDocDialogOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <Dialog.Title className="text-lg font-semibold">New document</Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-slate-500">
              Create a collaborative document in {activeWorkspace?.name}.
            </Dialog.Description>
            <form
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!activeWorkspace || !newDocTitle.trim()) return;
                createDocMutation.mutate({
                  workspaceId: activeWorkspace.id,
                  title: newDocTitle.trim(),
                  type: newDocType,
                });
              }}
            >
              <input
                type="text"
                autoFocus
                placeholder="Untitled document"
                value={newDocTitle}
                onChange={(e) => setNewDocTitle(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewDocType('doc')}
                  className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium ${
                    newDocType === 'doc'
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                      : 'border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  Document
                </button>
                <button
                  type="button"
                  onClick={() => setNewDocType('canvas')}
                  className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium ${
                    newDocType === 'canvas'
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                      : 'border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  Canvas Board
                </button>
              </div>
              <div className="flex justify-end gap-2">
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  disabled={createDocMutation.isPending || !newDocTitle.trim()}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
                >
                  Create
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Create Workspace Dialog */}
      <Dialog.Root open={newWsDialogOpen} onOpenChange={setNewWsDialogOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <Dialog.Title className="text-lg font-semibold">New workspace</Dialog.Title>
            <form
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!newWsName.trim()) return;
                createWorkspaceMutation.mutate(newWsName.trim());
              }}
            >
              <input
                type="text"
                autoFocus
                placeholder="Engineering Docs"
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
              />
              <div className="flex justify-end gap-2">
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  disabled={createWorkspaceMutation.isPending || !newWsName.trim()}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
                >
                  Create
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Rename Document Dialog */}
      <Dialog.Root open={Boolean(renameDoc)} onOpenChange={(open) => !open && setRenameDoc(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <Dialog.Title className="text-lg font-semibold">Rename document</Dialog.Title>
            <form
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!renameDoc || !renameTitle.trim()) return;
                renameDocMutation.mutate({ id: renameDoc.id, title: renameTitle.trim() });
              }}
            >
              <input
                type="text"
                autoFocus
                value={renameTitle}
                onChange={(e) => setRenameTitle(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
              />
              <div className="flex justify-end gap-2">
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  disabled={renameDocMutation.isPending || !renameTitle.trim()}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
                >
                  Save
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <SearchPalette open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  );
}
