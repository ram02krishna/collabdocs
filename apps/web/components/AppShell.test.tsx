// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppShell, useShellFocus } from './AppShell';
import type * as WorkspaceModule from './WorkspaceProvider';
import { ThemeProvider } from './ThemeProvider';
import { ToastProvider } from './ToastProvider';
import { TooltipProvider } from './ui';

const docs = [
  {
    id: 'd1',
    title: 'Roadmap',
    type: 'doc',
    role: 'owner',
    parentId: null,
    updatedAt: '2026-12-01T10:00:00Z',
  },
  {
    id: 'c1',
    title: 'Launch board',
    type: 'canvas',
    role: 'editor',
    parentId: null,
    updatedAt: '2026-12-02T10:00:00Z',
  },
];
const workspace = {
  workspaces: [{ id: 'w1', name: 'Acme', role: 'owner' }],
  workspacesLoading: false,
  activeWorkspace: { id: 'w1', name: 'Acme', role: 'owner' },
  selectWorkspace: vi.fn(),
  documents: docs,
  documentsLoading: false,
  sharedDocuments: [],
  trashedDocuments: [],
  createDocument: vi.fn(async () => docs[0]),
  createWorkspace: vi.fn(),
  deleteWorkspace: vi.fn(),
  renameDocument: vi.fn(),
  deleteDocument: vi.fn(),
  restoreDocument: vi.fn(),
  permanentDeleteDocument: vi.fn(),
};

vi.mock('./WorkspaceProvider', async () => {
  const actual = await vi.importActual<typeof WorkspaceModule>('./WorkspaceProvider');
  return { ...actual, useWorkspace: () => workspace };
});
vi.mock('./AuthProvider', () => ({
  useAuth: () => ({
    user: { id: 'u1', name: 'Ada Lovelace', email: 'ada@example.com' },
    isLoading: false,
    logout: vi.fn(),
  }),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

beforeAll(() => {
  class RO {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  (globalThis as unknown as { ResizeObserver: typeof RO }).ResizeObserver = RO;
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function Wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <ThemeProvider>
        <TooltipProvider>
          <ToastProvider>{children}</ToastProvider>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

function FocusPage() {
  useShellFocus(true);
  return <div>canvas page</div>;
}

describe('AppShell', () => {
  it('renders the top navigation and the document tree', () => {
    render(
      <AppShell>
        <div>page body</div>
      </AppShell>,
      { wrapper: Wrapper },
    );
    expect(screen.getByText('page body')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open search' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create new' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'User menu' })).toBeTruthy();
    const tree = screen.getByRole('tree');
    expect(within(tree).getByText('Roadmap')).toBeTruthy();
    expect(within(tree).getByText('Launch board')).toBeTruthy();
    expect(screen.getByLabelText('Select workspace')).toBeTruthy();
  });

  it('collapses the sidebar from the menu button and remembers the choice', () => {
    render(
      <AppShell>
        <div />
      </AppShell>,
      { wrapper: Wrapper },
    );
    const aside = screen.getByLabelText('Sidebar', { selector: 'aside' });
    expect(aside.className).toContain('w-[272px]');
    window.matchMedia = ((q: string) => ({
      matches: q.includes('1024'),
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(aside.className).toContain('w-0');
    expect(localStorage.getItem('collabdocs-sidebar')).toBe('closed');
  });

  it('tucks the sidebar away while a page asks for focus mode', () => {
    render(
      <AppShell>
        <FocusPage />
      </AppShell>,
      { wrapper: Wrapper },
    );
    const aside = screen.getByLabelText('Sidebar', { selector: 'aside' });
    expect(aside.className).toContain('w-0');
    expect(screen.getByRole('button', { name: 'Open sidebar' })).toBeTruthy();
  });

  it('opens the account menu with theme and sign-out', async () => {
    render(
      <AppShell>
        <div />
      </AppShell>,
      { wrapper: Wrapper },
    );
    fireEvent.pointerDown(screen.getByRole('button', { name: 'User menu' }), {
      button: 0,
      ctrlKey: false,
    });
    expect(await screen.findByText('ada@example.com')).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeTruthy();
  });

  it('opens the modern workspace menu and exposes per-workspace delete', async () => {
    render(
      <AppShell>
        <div />
      </AppShell>,
      { wrapper: Wrapper },
    );
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Select workspace' }), {
      button: 0,
      ctrlKey: false,
    });
    expect(await screen.findByRole('menuitem', { name: /Acme/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete workspace Acme' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'New workspace' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Delete workspace' })).toBeNull();
  });

  it('opens trash modal and workspace members modal from sidebar controls', async () => {
    render(
      <AppShell>
        <div />
      </AppShell>,
      { wrapper: Wrapper },
    );

    fireEvent.click(screen.getByRole('button', { name: 'Trash' }));
    expect(await screen.findByText('Trash is empty')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Workspace members' }));
    expect(await screen.findByText('Acme members')).toBeTruthy();
  });

  it('renames documents inline inside the sidebar without opening a dialog', async () => {
    workspace.renameDocument.mockClear();
    render(
      <AppShell>
        <div />
      </AppShell>,
      { wrapper: Wrapper },
    );

    fireEvent.click(screen.getByRole('button', { name: 'Rename Roadmap' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    const input = screen.getByLabelText('Rename Roadmap input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Q4 Roadmap' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));
    expect(workspace.renameDocument).toHaveBeenCalledWith('d1', 'Q4 Roadmap');
  });
});
