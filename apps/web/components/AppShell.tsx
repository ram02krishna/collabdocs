'use client';

import * as Dialog from '@radix-ui/react-dialog';
import {
  Check,
  ChevronsUpDown,
  FileText,
  FolderPlus,
  Home,
  LayoutGrid,
  LogOut,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import type { ApiDocument, ApiWorkspace } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useAuth } from './AuthProvider';
import { SearchPalette } from './SearchPalette';
import { ThemeToggle } from './ThemeProvider';
import { TOPBAR_ACTIONS_ID, TOPBAR_SLOT_ID } from './TopBar';
import { TrashModal } from './TrashModal';
import { WorkspaceMembersModal } from './WorkspaceMembersModal';
import {
  Avatar,
  Button,
  IconButton,
  Input,
  Kbd,
  LogoMark,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
  Modal,
} from './ui';
import { canEditRole, isOwnerRole, useWorkspace } from './WorkspaceProvider';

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

interface ShellContextValue {
  setFocus: (on: boolean) => void;
}

const ShellContext = createContext<ShellContextValue | null>(null);

/**
 * While `active`, the shell tucks the sidebar away behind the menu button so the page (e.g. the
 * canvas) gets the full width. Pages opt in; the shell restores itself when they unmount.
 */
export function useShellFocus(active: boolean): void {
  const ctx = useContext(ShellContext);
  useEffect(() => {
    if (!active || !ctx) return;
    ctx.setFocus(true);
    return () => ctx.setFocus(false);
  }, [active, ctx]);
}

function DocIcon({
  type,
  active,
  className,
}: {
  type: ApiDocument['type'];
  active?: boolean;
  className?: string;
}) {
  const Icon = type === 'canvas' ? LayoutGrid : FileText;
  return (
    <span
      aria-hidden
      className={cn(
        'flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md transition-colors',
        type === 'canvas' || active ? 'bg-brand-soft text-brand-ink' : 'bg-subtle text-muted',
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5" />
    </span>
  );
}

interface SidebarProps {
  onNewDoc: (type: 'doc' | 'canvas') => void;
  onNewWorkspace: () => void;
  onOpenMembers: () => void;
  onOpenTrash: () => void;
  onDeleteWorkspace: (workspace: ApiWorkspace) => void;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (doc: ApiDocument) => void;
}

function SectionLabel({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-1 flex items-center justify-between px-2">
      <span className="text-[11px] font-semibold tracking-wide text-faint">{children}</span>
      {action}
    </div>
  );
}

function SidebarContent({
  onNewDoc,
  onNewWorkspace,
  onOpenMembers,
  onOpenTrash,
  onDeleteWorkspace,
  onRename,
  onDelete,
}: SidebarProps) {
  const pathname = usePathname();
  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const {
    workspaces,
    workspacesLoading,
    activeWorkspace,
    selectWorkspace,
    documents,
    documentsLoading,
    sharedDocuments,
    trashedDocuments,
  } = useWorkspace();

  const tree = useMemo(() => buildDocumentTree(documents), [documents]);

  function startRename(doc: ApiDocument) {
    setEditingId(doc.id);
    setEditingTitle(doc.title);
  }

  function cancelRename() {
    setEditingId(null);
    setEditingTitle('');
  }

  async function commitRename(doc: ApiDocument) {
    const next = editingTitle.trim();
    if (!next || next === doc.title) {
      cancelRename();
      return;
    }
    setSavingId(doc.id);
    try {
      await onRename(doc.id, next);
      cancelRename();
    } catch {
      // provider already surfaced toast; keep input open so user can retry or cancel
    } finally {
      setSavingId(null);
    }
  }

  function renderTree(parentId: string | null, depth = 0): ReactNode {
    const items = tree.get(parentId) ?? [];
    if (items.length === 0) return null;
    return (
      <ul className="space-y-0.5" role={depth === 0 ? 'tree' : 'group'}>
        {items.map((doc) => {
          const active = pathname === `/d/${doc.id}`;
          const isEditing = editingId === doc.id;
          return (
            <li key={doc.id} role="treeitem" aria-selected={active}>
              {isEditing ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void commitRename(doc);
                  }}
                  className={cn(
                    'flex items-center gap-1.5 rounded-[10px] bg-surface py-0.5 pr-1 text-sm ring-1 ring-brand shadow-ring',
                  )}
                  style={{ paddingLeft: `${depth * 14 + 6}px` }}
                >
                  <DocIcon type={doc.type} active={active} />
                  <input
                    autoFocus
                    maxLength={200}
                    value={editingTitle}
                    aria-label={`Rename ${doc.title} input`}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        cancelRename();
                      }
                    }}
                    onBlur={() => {
                      if (savingId !== doc.id) void commitRename(doc);
                    }}
                    className="h-7 min-w-0 flex-1 bg-transparent text-sm text-fg focus:outline-none"
                  />
                  <IconButton
                    type="submit"
                    label="Save name"
                    size="sm"
                    noTooltip
                    onMouseDown={(e) => e.preventDefault()}
                    disabled={!editingTitle.trim() || savingId === doc.id}
                  >
                    <Check className="h-3.5 w-3.5 text-brand-ink" />
                  </IconButton>
                  <IconButton
                    label="Cancel rename"
                    size="sm"
                    noTooltip
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={cancelRename}
                  >
                    <X className="h-3.5 w-3.5" />
                  </IconButton>
                </form>
              ) : (
                <div
                  className={cn(
                    'group flex items-center rounded-[10px] pr-1 text-sm transition-colors',
                    active
                      ? 'bg-brand-soft font-semibold text-brand-ink'
                      : 'text-fg/80 hover:bg-subtle hover:text-fg',
                  )}
                  style={{ paddingLeft: `${depth * 14 + 6}px` }}
                >
                  <Link
                    href={`/d/${doc.id}`}
                    className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5"
                  >
                    <DocIcon type={doc.type} active={active} />
                    <span className="truncate">{doc.title}</span>
                  </Link>
                  <div className="flex shrink-0 items-center gap-0.5 opacity-100 transition lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100">
                    {canEditRole(doc.role) ? (
                      <IconButton
                        label={`Rename ${doc.title}`}
                        size="sm"
                        noTooltip
                        onClick={() => startRename(doc)}
                        className="hover:bg-hover"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </IconButton>
                    ) : null}
                    {isOwnerRole(doc.role) ? (
                      <IconButton
                        label={`Delete ${doc.title}`}
                        size="sm"
                        tone="danger"
                        noTooltip
                        onClick={() => onDelete(doc)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconButton>
                    ) : null}
                  </div>
                </div>
              )}
              {renderTree(doc.id, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="flex h-full w-[272px] flex-col">
      <div className="flex h-14 shrink-0 items-center px-4">
        <Link href="/" className="flex items-center gap-2.5 text-[15px] font-bold tracking-tight">
          <LogoMark />
          <span>CollabDocs</span>
        </Link>
      </div>

      <div className="px-3 pb-3">
        <div>
          <SectionLabel
            action={
              <div className="-mr-1 flex items-center gap-0.5">
                {activeWorkspace ? (
                  <IconButton
                    label="Workspace members"
                    size="md"
                    tooltipSide="right"
                    onClick={onOpenMembers}
                  >
                    <Users className="h-4 w-4" />
                  </IconButton>
                ) : null}
                <IconButton
                  label="New workspace"
                  size="md"
                  tooltipSide="right"
                  onClick={onNewWorkspace}
                >
                  <FolderPlus className="h-4 w-4" />
                </IconButton>
              </div>
            }
          >
            Workspace
          </SectionLabel>
          {workspacesLoading ? (
            <div className="h-11 animate-pulse rounded-xl bg-subtle" />
          ) : workspaces.length > 0 ? (
            <Menu open={wsMenuOpen} onOpenChange={setWsMenuOpen}>
              <MenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Select workspace"
                  className="group flex h-11 w-full items-center gap-2.5 rounded-xl border border-line-strong bg-surface px-2.5 text-left shadow-card transition hover:border-faint hover:bg-subtle/40 focus-visible:border-brand focus-visible:shadow-ring focus-visible:outline-none"
                >
                  <span
                    aria-hidden
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#7a64f5] to-[#5b46d6] text-xs font-bold text-white shadow-sm"
                  >
                    {(activeWorkspace?.name ?? 'W').charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold leading-tight text-fg">
                      {activeWorkspace?.name ?? 'Select workspace'}
                    </span>
                    <span className="block truncate text-[11px] capitalize leading-tight text-muted">
                      {activeWorkspace?.role ?? 'member'}
                    </span>
                  </span>
                  <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted transition group-hover:text-fg" />
                </button>
              </MenuTrigger>
              <MenuContent align="start" className="w-[248px]">
                <MenuLabel>Workspaces</MenuLabel>
                <div className="space-y-0.5">
                  {workspaces.map((ws) => {
                    const selected = ws.id === activeWorkspace?.id;
                    return (
                      <div key={ws.id} className="group/ws flex items-center gap-1">
                        <MenuItem
                          onSelect={() => selectWorkspace(ws.id)}
                          className={cn(
                            'min-w-0 flex-1 py-1.5',
                            selected && 'bg-brand-soft/60 font-semibold text-brand-ink',
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <span
                              aria-hidden
                              className={cn(
                                'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold',
                                selected
                                  ? 'bg-gradient-to-br from-[#7a64f5] to-[#5b46d6] text-white shadow-sm'
                                  : 'bg-subtle text-muted',
                              )}
                            >
                              {ws.name.charAt(0).toUpperCase()}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm leading-tight">
                                {ws.name}
                              </span>
                              <span className="block truncate text-[11px] font-normal capitalize leading-tight text-muted">
                                {ws.role}
                              </span>
                            </span>
                            {selected ? (
                              <Check className="h-4 w-4 shrink-0 text-brand-ink" />
                            ) : null}
                          </span>
                        </MenuItem>
                        {isOwnerRole(ws.role) ? (
                          <IconButton
                            label={`Delete workspace ${ws.name}`}
                            size="md"
                            tone="danger"
                            noTooltip
                            onClick={() => {
                              setWsMenuOpen(false);
                              onDeleteWorkspace(ws);
                            }}
                            className="mr-0.5"
                          >
                            <Trash2 className="h-4 w-4" />
                          </IconButton>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </MenuContent>
            </Menu>
          ) : (
            <p className="px-2 text-xs text-muted">No workspaces</p>
          )}
        </div>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-4" aria-label="Documents">
        <Link
          href="/"
          className={cn(
            'mb-4 flex items-center gap-2.5 rounded-[10px] px-1.5 py-1.5 text-sm transition-colors',
            pathname === '/'
              ? 'bg-brand-soft font-semibold text-brand-ink'
              : 'text-fg/80 hover:bg-subtle hover:text-fg',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'flex h-[22px] w-[22px] items-center justify-center rounded-md',
              pathname === '/' ? 'bg-brand-soft text-brand-ink' : 'bg-subtle text-muted',
            )}
          >
            <Home className="h-3.5 w-3.5" />
          </span>
          Home
        </Link>

        <SectionLabel
          action={
            <Menu>
              <MenuTrigger asChild>
                <Button
                  size="sm"
                  variant="soft"
                  disabled={!activeWorkspace}
                  aria-label="New document"
                  icon={<Plus className="h-3.5 w-3.5" />}
                  className="-mr-1 h-7 gap-1 rounded-lg px-2.5 text-xs font-semibold"
                >
                  New
                </Button>
              </MenuTrigger>
              <MenuContent align="end" className="min-w-[190px]">
                <MenuItem icon={<FileText className="h-4 w-4" />} onSelect={() => onNewDoc('doc')}>
                  New document
                </MenuItem>
                <MenuItem
                  icon={<LayoutGrid className="h-4 w-4" />}
                  onSelect={() => onNewDoc('canvas')}
                >
                  New canvas
                </MenuItem>
              </MenuContent>
            </Menu>
          }
        >
          Documents
        </SectionLabel>

        {documentsLoading ? (
          <div className="space-y-2 px-1">
            <div className="h-8 animate-pulse rounded-[10px] bg-subtle" />
            <div className="h-8 animate-pulse rounded-[10px] bg-subtle" />
            <div className="h-8 animate-pulse rounded-[10px] bg-subtle" />
          </div>
        ) : documents.length > 0 ? (
          renderTree(null)
        ) : (
          <p className="rounded-xl border border-dashed border-line-strong p-3 text-center text-xs text-muted">
            No documents yet. Create one to get started.
          </p>
        )}

        {sharedDocuments.length > 0 ? (
          <div className="mt-6">
            <SectionLabel>
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-3 w-3" /> Shared with me
              </span>
            </SectionLabel>
            <ul className="space-y-0.5">
              {sharedDocuments.map((doc) => {
                const active = pathname === `/d/${doc.id}`;
                return (
                  <li key={doc.id}>
                    <Link
                      href={`/d/${doc.id}`}
                      className={cn(
                        'flex items-center gap-2.5 rounded-[10px] px-1.5 py-1.5 text-sm transition-colors',
                        active
                          ? 'bg-brand-soft font-semibold text-brand-ink'
                          : 'text-fg/80 hover:bg-subtle hover:text-fg',
                      )}
                    >
                      <DocIcon type={doc.type} active={active} />
                      <span className="truncate">{doc.title}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </nav>

      <div className="shrink-0 border-t border-line p-2.5">
        <button
          type="button"
          onClick={onOpenTrash}
          className="flex h-9 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-sm text-muted transition hover:bg-subtle hover:text-fg"
        >
          <Trash2 className="h-4 w-4 shrink-0" />
          <span className="flex-1 text-left">Trash</span>
          {trashedDocuments.length > 0 ? (
            <span className="rounded-full bg-subtle px-2 py-0.5 text-[11px] font-semibold text-fg">
              {trashedDocuments.length}
            </span>
          ) : null}
        </button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, isLoading: authLoading, logout } = useAuth();
  const {
    activeWorkspace,
    createDocument,
    createWorkspace,
    deleteWorkspace,
    renameDocument,
    deleteDocument,
  } = useWorkspace();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [focusCount, setFocusCount] = useState(0);
  const focusMode = focusCount > 0;
  const shellContext = useMemo<ShellContextValue>(
    () => ({ setFocus: (on) => setFocusCount((n) => Math.max(0, n + (on ? 1 : -1))) }),
    [],
  );

  useEffect(() => {
    try {
      if (localStorage.getItem('collabdocs-sidebar') === 'closed') setSidebarOpen(false);
    } catch {
      /* storage unavailable */
    }
  }, []);

  function toggleSidebar() {
    const desktop = window.matchMedia('(min-width: 1024px)').matches;
    if (desktop && !focusMode) {
      setSidebarOpen((open) => {
        try {
          localStorage.setItem('collabdocs-sidebar', open ? 'closed' : 'open');
        } catch {
          /* storage unavailable */
        }
        return !open;
      });
    } else {
      setDrawerOpen(true);
    }
  }
  const [searchOpen, setSearchOpen] = useState(false);
  const [newDocType, setNewDocType] = useState<'doc' | 'canvas' | null>(null);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newWsOpen, setNewWsOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [membersOpen, setMembersOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [deleteWsTarget, setDeleteWsTarget] = useState<ApiWorkspace | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ApiDocument | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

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

  async function guarded(action: () => Promise<unknown>, onDone: () => void) {
    setBusy(true);
    try {
      await action();
      onDone();
    } catch {
      // the provider already surfaced a toast
    } finally {
      setBusy(false);
    }
  }

  function submitNewDoc(e: FormEvent) {
    e.preventDefault();
    if (!newDocType) return;
    const title =
      newDocTitle.trim() || (newDocType === 'canvas' ? 'Untitled canvas' : 'Untitled document');
    void guarded(
      () => createDocument({ title, type: newDocType }),
      () => {
        setNewDocType(null);
        setNewDocTitle('');
      },
    );
  }

  const sidebar = (
    <SidebarContent
      onNewDoc={(type) => {
        setNewDocTitle('');
        setNewDocType(type);
      }}
      onNewWorkspace={() => setNewWsOpen(true)}
      onOpenMembers={() => setMembersOpen(true)}
      onOpenTrash={() => setTrashOpen(true)}
      onDeleteWorkspace={setDeleteWsTarget}
      onRename={renameDocument}
      onDelete={setDeleteTarget}
    />
  );

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-sm text-muted animate-fade-in">
          <LogoMark className="h-10 w-10 animate-pulse" />
          Loading your workspace…
        </div>
      </div>
    );
  }

  const inlineSidebar = sidebarOpen && !focusMode;

  return (
    <ShellContext.Provider value={shellContext}>
      <div className="flex h-screen overflow-hidden bg-bg">
        <aside
          aria-label="Sidebar"
          aria-hidden={!inlineSidebar}
          className={cn(
            'hidden shrink-0 overflow-hidden border-r border-line bg-surface transition-[width] duration-200 ease-out lg:block',
            inlineSidebar ? 'w-[272px]' : 'w-0 border-r-0',
          )}
          {...(!inlineSidebar ? { inert: true } : {})}
        >
          {sidebar}
        </aside>

        <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
          <Dialog.Portal>
            <Dialog.Overlay
              className={cn(
                'fixed inset-0 z-40 animate-fade-in bg-fg/25 backdrop-blur-[2px]',
                !focusMode && 'lg:hidden',
              )}
            />
            <Dialog.Content
              aria-describedby={undefined}
              className={cn(
                'fixed inset-y-0 left-0 z-50 w-[82vw] max-w-[272px] animate-slide-in-left bg-surface shadow-pop focus:outline-none',
                !focusMode && 'lg:hidden',
              )}
            >
              <Dialog.Title className="sr-only">Navigation</Dialog.Title>
              {sidebar}
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="relative z-40 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-surface px-3 sm:px-4">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <IconButton
                label={inlineSidebar ? 'Collapse sidebar' : 'Open sidebar'}
                onClick={toggleSidebar}
                tooltipSide="bottom"
              >
                <PanelLeft className="h-[18px] w-[18px]" />
              </IconButton>
              {!inlineSidebar ? (
                <Link href="/" aria-label="CollabDocs home" className="hidden shrink-0 sm:block">
                  <LogoMark className="h-7 w-7 rounded-lg" />
                </Link>
              ) : null}
              <Link
                href="/"
                className="hidden max-w-[9rem] shrink-0 truncate rounded-lg px-1.5 py-1 text-sm font-medium text-muted transition-colors hover:bg-subtle hover:text-fg xl:block"
              >
                {activeWorkspace?.name ?? 'Workspace'}
              </Link>
              <div id={TOPBAR_SLOT_ID} className="flex min-w-0 items-center gap-1.5" />
            </div>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Open search"
              className="hidden h-9 w-[190px] shrink-0 items-center gap-2 rounded-full bg-subtle px-3 text-sm text-muted transition hover:bg-hover hover:text-fg lg:flex xl:w-[260px]"
            >
              <Search className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate text-left">Search documents</span>
              <Kbd className="shrink-0">Ctrl K</Kbd>
            </button>

            <div className="flex shrink-0 items-center justify-end gap-2">
              <IconButton label="Search" className="lg:hidden" onClick={() => setSearchOpen(true)}>
                <Search className="h-[18px] w-[18px]" />
              </IconButton>
              <div id={TOPBAR_ACTIONS_ID} className="flex shrink-0 items-center" />
              <Menu>
                <MenuTrigger asChild>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!activeWorkspace}
                    icon={<Plus className="h-3.5 w-3.5" />}
                    aria-label="Create new"
                  >
                    <span className="max-sm:sr-only">New</span>
                  </Button>
                </MenuTrigger>
                <MenuContent align="end" className="min-w-[200px]">
                  <MenuItem
                    icon={<FileText className="h-4 w-4" />}
                    onSelect={() => {
                      setNewDocTitle('');
                      setNewDocType('doc');
                    }}
                  >
                    New document
                  </MenuItem>
                  <MenuItem
                    icon={<LayoutGrid className="h-4 w-4" />}
                    onSelect={() => {
                      setNewDocTitle('');
                      setNewDocType('canvas');
                    }}
                  >
                    New canvas
                  </MenuItem>
                </MenuContent>
              </Menu>
              <Menu>
                <MenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="User menu"
                    className="rounded-full transition-transform hover:scale-105 active:scale-95"
                  >
                    <Avatar name={user?.name ?? 'Account'} size="md" />
                  </button>
                </MenuTrigger>
                <MenuContent align="end" className="min-w-[240px]">
                  <div className="px-2.5 pb-2 pt-1.5">
                    <p className="truncate text-sm font-semibold">{user?.name ?? 'Account'}</p>
                    <p className="truncate text-xs text-muted">{user?.email}</p>
                  </div>
                  <MenuSeparator />
                  <MenuLabel>Appearance</MenuLabel>
                  <div className="px-2.5 pb-2">
                    <ThemeToggle className="w-full justify-between" />
                  </div>
                  <MenuSeparator />
                  <MenuItem
                    tone="danger"
                    icon={<LogOut className="h-4 w-4" />}
                    onSelect={() => void logout()}
                  >
                    Sign out
                  </MenuItem>
                </MenuContent>
              </Menu>
            </div>
          </header>
          <main className="relative min-h-0 flex-1 overflow-y-auto" id="main-content">
            {children}
          </main>
        </div>

        <SearchPalette open={searchOpen} onOpenChange={setSearchOpen} />

        <WorkspaceMembersModal
          workspace={activeWorkspace}
          open={membersOpen}
          onOpenChange={setMembersOpen}
        />

        <TrashModal open={trashOpen} onOpenChange={setTrashOpen} />

        <Modal
          open={newDocType !== null}
          onOpenChange={(open) => !open && setNewDocType(null)}
          title={newDocType === 'canvas' ? 'New canvas' : 'New document'}
          description={`Create it in ${activeWorkspace?.name ?? 'this workspace'}.`}
        >
          <form onSubmit={submitNewDoc} className="space-y-4">
            <Input
              autoFocus
              maxLength={200}
              value={newDocTitle}
              onChange={(e) => setNewDocTitle(e.target.value)}
              placeholder={newDocType === 'canvas' ? 'Untitled canvas' : 'Untitled document'}
              aria-label="Title"
            />
            <div className="flex justify-end gap-2">
              <Button onClick={() => setNewDocType(null)}>Cancel</Button>
              <Button type="submit" variant="primary" loading={busy}>
                Create
              </Button>
            </div>
          </form>
        </Modal>

        <Modal
          open={newWsOpen}
          onOpenChange={setNewWsOpen}
          title="New workspace"
          description="Workspaces group documents and members."
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const name = newWsName.trim();
              if (!name) return;
              void guarded(
                () => createWorkspace(name),
                () => {
                  setNewWsOpen(false);
                  setNewWsName('');
                },
              );
            }}
            className="space-y-4"
          >
            <Input
              autoFocus
              maxLength={100}
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              placeholder="Engineering"
              aria-label="Workspace name"
            />
            <div className="flex justify-end gap-2">
              <Button onClick={() => setNewWsOpen(false)}>Cancel</Button>
              <Button type="submit" variant="primary" loading={busy} disabled={!newWsName.trim()}>
                Create
              </Button>
            </div>
          </form>
        </Modal>

        <Modal
          open={deleteTarget !== null}
          onOpenChange={(open) => !open && setDeleteTarget(null)}
          title="Move to trash?"
          description={`"${deleteTarget?.title ?? ''}" will be removed for everyone. You can undo this right after.`}
        >
          <div className="flex justify-end gap-2">
            <Button onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() => {
                const target = deleteTarget;
                if (!target) return;
                void guarded(
                  () => deleteDocument(target),
                  () => setDeleteTarget(null),
                );
              }}
            >
              Move to trash
            </Button>
          </div>
        </Modal>

        <Modal
          open={deleteWsTarget !== null}
          onOpenChange={(open) => !open && setDeleteWsTarget(null)}
          title="Delete workspace?"
          description={`"${deleteWsTarget?.name ?? ''}" and all of its documents will be permanently deleted. This cannot be undone.`}
        >
          <div className="flex justify-end gap-2">
            <Button onClick={() => setDeleteWsTarget(null)}>Cancel</Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() => {
                const target = deleteWsTarget;
                if (!target) return;
                void guarded(
                  () => deleteWorkspace(target),
                  () => setDeleteWsTarget(null),
                );
              }}
            >
              Delete workspace
            </Button>
          </div>
        </Modal>
      </div>
    </ShellContext.Provider>
  );
}
