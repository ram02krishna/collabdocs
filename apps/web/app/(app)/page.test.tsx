// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HomePage from './page';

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
const createDocument = vi.fn(async () => docs[0]);

vi.mock('@/components/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'u1', name: 'Ada Lovelace', email: 'a@x.io' } }),
}));
vi.mock('@/components/WorkspaceProvider', () => ({
  useWorkspace: () => ({
    activeWorkspace: { id: 'w1', name: 'Acme' },
    documents: docs,
    documentsLoading: false,
    sharedDocuments: [
      {
        id: 's1',
        title: 'Shared plan',
        type: 'canvas',
        role: 'viewer',
        parentId: null,
        updatedAt: '2026-12-03T10:00:00Z',
      },
    ],
    createDocument,
  }),
}));

afterEach(cleanup);

describe('Home', () => {
  it('greets the user and lists documents and shared items', () => {
    render(<HomePage />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Welcome back, Ada');
    expect(screen.getByText('Roadmap')).toBeTruthy();
    expect(screen.getByText('Launch board')).toBeTruthy();
    expect(screen.getByText('Shared plan')).toBeTruthy();
  });

  it('filters by type', () => {
    render(<HomePage />);
    fireEvent.click(screen.getByRole('radio', { name: 'Canvases' }));
    expect(screen.queryByText('Roadmap')).toBeNull();
    expect(screen.getByText('Launch board')).toBeTruthy();
    expect(screen.getByText('Shared plan')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Documents' }));
    expect(screen.getByText('Roadmap')).toBeTruthy();
    expect(screen.queryByText('Launch board')).toBeNull();
  });

  it('creates a titled canvas', async () => {
    render(<HomePage />);
    fireEvent.change(screen.getByLabelText('New document title'), {
      target: { value: 'Sprint map' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Canvas' }));
    await vi.waitFor(() =>
      expect(createDocument).toHaveBeenCalledWith({ title: 'Sprint map', type: 'canvas' }),
    );
    const form = screen.getByLabelText('New document title').closest('form')!;
    expect(within(form).getByRole('button', { name: 'Document' })).toBeTruthy();
  });
});
