'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiClientError, type ApiDocument, type ApiWorkspace } from '@/lib/api';
import { useAuth } from './AuthProvider';
import { useToast } from './ToastProvider';

const STORAGE_KEY = 'collabdocs-workspace';

export type DocRole = NonNullable<ApiDocument['role']>;
const RANK: Record<DocRole, number> = { viewer: 0, commenter: 1, editor: 2, owner: 3 };
export const canEditRole = (role?: ApiDocument['role']) => RANK[role ?? 'viewer'] >= RANK.editor;
export const isOwnerRole = (role?: ApiDocument['role']) => role === 'owner';

interface WorkspaceContextValue {
  workspaces: ApiWorkspace[];
  workspacesLoading: boolean;
  activeWorkspace: ApiWorkspace | null;
  selectWorkspace: (id: string) => void;
  documents: ApiDocument[];
  documentsLoading: boolean;
  /** True when the list could not be loaded, so an empty list isn't mistaken for no documents. */
  documentsError: boolean;
  retryDocuments: () => void;
  sharedDocuments: ApiDocument[];
  trashedDocuments: ApiDocument[];
  createWorkspace: (name: string) => Promise<ApiWorkspace>;
  renameWorkspace: (id: string, name: string) => Promise<void>;
  deleteWorkspace: (workspace: ApiWorkspace) => Promise<void>;
  createDocument: (input: {
    title: string;
    type: 'doc' | 'canvas';
    parentId?: string | null;
  }) => Promise<ApiDocument>;
  renameDocument: (id: string, title: string) => Promise<void>;
  deleteDocument: (doc: ApiDocument) => Promise<void>;
  restoreDocument: (doc: ApiDocument) => Promise<void>;
  permanentDeleteDocument: (doc: ApiDocument) => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiClientError ? err.message : fallback;
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    try {
      setSelectedId(localStorage.getItem(STORAGE_KEY));
    } catch {
      // storage unavailable
    }
  }, []);

  const { data: workspaces = [], isLoading: workspacesLoading } = useQuery({
    queryKey: ['workspaces'],
    queryFn: async () => (await api.listWorkspaces()).workspaces,
    enabled: Boolean(user),
  });

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === selectedId) ?? workspaces[0] ?? null,
    [workspaces, selectedId],
  );

  const selectWorkspace = useCallback((id: string) => {
    setSelectedId(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // ignore
    }
  }, []);

  const {
    data: documents = [],
    isLoading: documentsLoading,
    isLoadingError: documentsError,
    refetch: refetchDocuments,
  } = useQuery({
    queryKey: ['documents', activeWorkspace?.id ?? 'none'],
    queryFn: async () => (await api.listDocuments(activeWorkspace?.id)).documents,
    enabled: Boolean(user && activeWorkspace),
  });

  const { data: sharedDocuments = [] } = useQuery({
    queryKey: ['documents', 'shared'],
    queryFn: async () => (await api.listSharedDocuments()).documents,
    enabled: Boolean(user),
  });

  const { data: trashedDocuments = [] } = useQuery({
    queryKey: ['documents', 'trash', activeWorkspace?.id ?? 'none'],
    queryFn: async () => (await api.listTrashedDocuments(activeWorkspace?.id)).documents,
    enabled: Boolean(user && activeWorkspace),
  });

  const invalidateDocs = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ['documents'] }),
    [queryClient],
  );

  const createWorkspace = useCallback(
    async (name: string) => {
      try {
        const res = await api.createWorkspace({ name });
        await queryClient.invalidateQueries({ queryKey: ['workspaces'] });
        selectWorkspace(res.workspace.id);
        notify(`Created workspace "${res.workspace.name}"`, 'success');
        return res.workspace;
      } catch (err) {
        notify(errorMessage(err, 'Failed to create workspace'), 'error');
        throw err;
      }
    },
    [notify, queryClient, selectWorkspace],
  );

  const renameWorkspace = useCallback(
    async (id: string, name: string) => {
      try {
        const res = await api.renameWorkspace(id, { name });
        await queryClient.invalidateQueries({ queryKey: ['workspaces'] });
        notify(`Renamed workspace to "${res.workspace.name}"`, 'success');
      } catch (err) {
        notify(errorMessage(err, 'Failed to rename workspace'), 'error');
        throw err;
      }
    },
    [notify, queryClient],
  );

  const deleteWorkspace = useCallback(
    async (workspace: ApiWorkspace) => {
      try {
        await api.deleteWorkspace(workspace.id);
        const remaining = workspaces.filter((w) => w.id !== workspace.id);
        const nextWorkspace = remaining[0] ?? null;
        if (selectedId === workspace.id || activeWorkspace?.id === workspace.id) {
          setSelectedId(nextWorkspace?.id ?? null);
          try {
            if (nextWorkspace) localStorage.setItem(STORAGE_KEY, nextWorkspace.id);
            else localStorage.removeItem(STORAGE_KEY);
          } catch {
            // ignore
          }
          if (pathname.startsWith('/d/')) {
            router.push('/home');
          }
        }
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['workspaces'] }),
          invalidateDocs(),
        ]);
        notify(`Deleted workspace "${workspace.name}"`, 'success');
      } catch (err) {
        notify(errorMessage(err, 'Failed to delete workspace'), 'error');
        throw err;
      }
    },
    [
      activeWorkspace?.id,
      invalidateDocs,
      notify,
      pathname,
      queryClient,
      router,
      selectedId,
      workspaces,
    ],
  );

  const createDocument = useCallback<WorkspaceContextValue['createDocument']>(
    async (input) => {
      if (!activeWorkspace) throw new Error('No active workspace');
      try {
        const res = await api.createDocument({ workspaceId: activeWorkspace.id, ...input });
        await invalidateDocs();
        notify(`Created "${res.document.title}"`, 'success');
        router.push(`/d/${res.document.id}`);
        return res.document;
      } catch (err) {
        notify(errorMessage(err, 'Failed to create document'), 'error');
        throw err;
      }
    },
    [activeWorkspace, invalidateDocs, notify, router],
  );

  const renameDocument = useCallback(
    async (id: string, title: string) => {
      try {
        await api.renameDocument(id, { title });
        await Promise.all([
          invalidateDocs(),
          queryClient.invalidateQueries({ queryKey: ['document', id] }),
        ]);
        notify('Document renamed', 'success');
      } catch (err) {
        notify(errorMessage(err, 'Failed to rename document'), 'error');
        throw err;
      }
    },
    [invalidateDocs, notify, queryClient],
  );

  const deleteDocument = useCallback(
    async (doc: ApiDocument) => {
      try {
        await api.deleteDocument(doc.id);
        await invalidateDocs();
        if (pathname === `/d/${doc.id}`) router.push('/home');
        notify(`Moved "${doc.title}" to trash`, 'info', {
          action: {
            label: 'Undo',
            onClick: () => {
              api
                .restoreDocument(doc.id)
                .then(() => invalidateDocs())
                .then(() => notify(`Restored "${doc.title}"`, 'success'))
                .catch((err: unknown) =>
                  notify(errorMessage(err, 'Failed to restore document'), 'error'),
                );
            },
          },
        });
      } catch (err) {
        notify(errorMessage(err, 'Failed to delete document'), 'error');
        throw err;
      }
    },
    [invalidateDocs, notify, pathname, router],
  );

  const restoreDocument = useCallback(
    async (doc: ApiDocument) => {
      try {
        await api.restoreDocument(doc.id);
        await invalidateDocs();
        notify(`Restored "${doc.title}"`, 'success');
      } catch (err) {
        notify(errorMessage(err, 'Failed to restore document'), 'error');
        throw err;
      }
    },
    [invalidateDocs, notify],
  );

  const permanentDeleteDocument = useCallback(
    async (doc: ApiDocument) => {
      try {
        await api.permanentDeleteDocument(doc.id);
        await invalidateDocs();
        notify(`Permanently deleted "${doc.title}"`, 'info');
      } catch (err) {
        notify(errorMessage(err, 'Failed to permanently delete document'), 'error');
        throw err;
      }
    },
    [invalidateDocs, notify],
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      workspaces,
      workspacesLoading,
      activeWorkspace,
      selectWorkspace,
      documents,
      documentsLoading,
      documentsError,
      retryDocuments: () => void refetchDocuments(),
      sharedDocuments,
      trashedDocuments,
      createWorkspace,
      renameWorkspace,
      deleteWorkspace,
      createDocument,
      renameDocument,
      deleteDocument,
      restoreDocument,
      permanentDeleteDocument,
    }),
    [
      workspaces,
      workspacesLoading,
      activeWorkspace,
      selectWorkspace,
      documents,
      documentsLoading,
      documentsError,
      refetchDocuments,
      sharedDocuments,
      trashedDocuments,
      createWorkspace,
      renameWorkspace,
      deleteWorkspace,
      createDocument,
      renameDocument,
      deleteDocument,
      restoreDocument,
      permanentDeleteDocument,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used within WorkspaceProvider');
  return ctx;
}
