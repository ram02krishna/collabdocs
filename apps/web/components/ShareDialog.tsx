'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Link2, Share2, Trash2, UserPlus, X } from 'lucide-react';
import { useState } from 'react';
import { ROLES, type Role } from '@collabdocs/shared';
import { api, ApiClientError } from '@/lib/api';
import { useToast } from './ToastProvider';

interface ShareDialogProps {
  docId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ShareDialog({ docId, open, onOpenChange }: ShareDialogProps) {
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('editor');
  const [linkRole, setLinkRole] = useState<Role>('viewer');
  const [expiresInHours, setExpiresInHours] = useState<string>('168');
  const [latestCreatedUrl, setLatestCreatedUrl] = useState<string | null>(null);

  const { data: permissionsData, isLoading: permsLoading } = useQuery({
    queryKey: ['doc-permissions', docId],
    queryFn: async () => (await api.listPermissions(docId)).permissions,
    enabled: open,
  });

  const { data: linksData, isLoading: linksLoading } = useQuery({
    queryKey: ['doc-share-links', docId],
    queryFn: async () => (await api.listShareLinks(docId)).shareLinks,
    enabled: open,
  });

  const grantMutation = useMutation({
    mutationFn: (input: { email: string; role: Role }) => api.grantPermission(docId, input),
    onSuccess: (res) => {
      setEmail('');
      void queryClient.invalidateQueries({ queryKey: ['doc-permissions', docId] });
      notify(`Granted ${res.permission.role} to ${res.permission.email}`, 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiClientError ? err.message : 'Failed to invite user', 'error');
    },
  });

  const updateMutation = useMutation({
    mutationFn: (input: { userId: string; role: Role }) =>
      api.updatePermission(docId, input.userId, { role: input.role }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['doc-permissions', docId] });
      notify('Updated collaborator role', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiClientError ? err.message : 'Failed to update role', 'error');
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (userId: string) => api.revokePermission(docId, userId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['doc-permissions', docId] });
      notify('Removed collaborator access', 'info');
    },
    onError: (err) => {
      notify(err instanceof ApiClientError ? err.message : 'Failed to revoke access', 'error');
    },
  });

  const createLinkMutation = useMutation({
    mutationFn: () => {
      const hours = Number(expiresInHours);
      return api.createShareLink(docId, {
        role: linkRole,
        ...(Number.isFinite(hours) && hours > 0 ? { expiresInHours: hours } : {}),
      });
    },
    onSuccess: (res) => {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      setLatestCreatedUrl(`${origin}/share/${res.token}`);
      void queryClient.invalidateQueries({ queryKey: ['doc-share-links', docId] });
      notify('Share link created', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiClientError ? err.message : 'Failed to create share link', 'error');
    },
  });

  const revokeLinkMutation = useMutation({
    mutationFn: (linkId: string) => api.revokeShareLink(docId, linkId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['doc-share-links', docId] });
      notify('Share link revoked', 'info');
    },
    onError: (err) => {
      notify(err instanceof ApiClientError ? err.message : 'Failed to revoke link', 'error');
    },
  });

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-full max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <Dialog.Title className="flex items-center gap-2 text-lg font-semibold">
              <Share2 className="h-4 w-4" />
              Share document
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close share dialog"
                className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <Dialog.Description className="mt-1 text-xs text-slate-500">
            Invite people by email or create a share link. Role changes take effect live.
          </Dialog.Description>

          {/* Invite by email */}
          <form
            className="mt-4 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!email.trim()) return;
              grantMutation.mutate({ email: email.trim(), role: inviteRole });
            }}
          >
            <input
              type="email"
              required
              placeholder="colleague@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-slate-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
            />
            <select
              aria-label="Invite role"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as Role)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm capitalize dark:border-slate-700 dark:bg-slate-950"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={grantMutation.isPending || !email.trim()}
              className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
            >
              <UserPlus className="h-4 w-4" />
              Invite
            </button>
          </form>

          {/* Collaborator overrides */}
          <div className="mt-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Document permissions
            </h3>
            {permsLoading ? (
              <div className="mt-2 h-10 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            ) : permissionsData && permissionsData.length > 0 ? (
              <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {permissionsData.map((p) => (
                  <li key={p.userId} className="flex items-center justify-between gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{p.name}</div>
                      <div className="truncate text-xs text-slate-500">{p.email}</div>
                    </div>
                    <select
                      aria-label={`Role for ${p.email}`}
                      value={p.role}
                      onChange={(e) =>
                        updateMutation.mutate({ userId: p.userId, role: e.target.value as Role })
                      }
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-xs capitalize dark:border-slate-700 dark:bg-slate-950"
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      aria-label={`Revoke ${p.email}`}
                      onClick={() => revokeMutation.mutate(p.userId)}
                      className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/60"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-slate-500">
                No per-document overrides yet. Workspace members inherit their workspace role.
              </p>
            )}
          </div>

          {/* Share links */}
          <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-800">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Share links
            </h3>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <select
                aria-label="Share link role"
                value={linkRole}
                onChange={(e) => setLinkRole(e.target.value as Role)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm capitalize dark:border-slate-700 dark:bg-slate-950"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <select
                aria-label="Share link expiry"
                value={expiresInHours}
                onChange={(e) => setExpiresInHours(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="24">Expires in 24h</option>
                <option value="168">Expires in 7d</option>
                <option value="">No expiry</option>
              </select>
              <button
                type="button"
                disabled={createLinkMutation.isPending}
                onClick={() => createLinkMutation.mutate()}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <Link2 className="h-4 w-4" />
                Create link
              </button>
            </div>

            {latestCreatedUrl && (
              <div className="mt-3 flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-2 text-xs dark:border-emerald-900 dark:bg-emerald-950/50">
                <input
                  readOnly
                  value={latestCreatedUrl}
                  className="min-w-0 flex-1 bg-transparent font-mono text-emerald-900 focus:outline-none dark:text-emerald-200"
                />
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(latestCreatedUrl);
                    notify('Copied share link', 'success');
                  }}
                  className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2 py-1 text-white hover:bg-emerald-800"
                >
                  <Copy className="h-3 w-3" />
                  Copy
                </button>
              </div>
            )}

            {linksLoading ? (
              <div className="mt-2 h-8 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            ) : linksData && linksData.length > 0 ? (
              <ul className="mt-3 space-y-1.5">
                {linksData.map((link) => (
                  <li
                    key={link.id}
                    className="flex items-center justify-between rounded-md border border-slate-200 px-3 py-1.5 text-xs dark:border-slate-800"
                  >
                    <div>
                      <span className="font-medium capitalize">{link.role}</span> link
                      <span className="ml-2 text-slate-500">
                        {link.expiresAt
                          ? `expires ${new Date(link.expiresAt).toLocaleDateString()}`
                          : 'never expires'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => revokeLinkMutation.mutate(link.id)}
                      className="text-red-600 hover:underline dark:text-red-400"
                    >
                      Revoke
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
