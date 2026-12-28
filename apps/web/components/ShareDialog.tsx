'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Link2, Trash2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { ROLES, type Role } from '@collabdocs/shared';
import { api, ApiClientError } from '@/lib/api';
import { useAuth } from './AuthProvider';
import { useToast } from './ToastProvider';
import { Avatar, Button, IconButton, Input, Modal, Select, type SelectOption } from './ui';

interface ShareDialogProps {
  docId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ROLE_META: Record<Role, { label: string; description: string }> = {
  owner: { label: 'Owner', description: 'Full access and permissions' },
  editor: { label: 'Editor', description: 'Can edit content' },
  commenter: { label: 'Commenter', description: 'Can view and comment' },
  viewer: { label: 'Viewer', description: 'Read-only access' },
};

const ROLE_OPTIONS: readonly SelectOption<Role>[] = ROLES.map((r) => ({
  value: r,
  ...ROLE_META[r],
}));

const LINK_ROLE_OPTIONS: readonly SelectOption<Role>[] = ROLES.filter((r) => r !== 'owner').map(
  (r) => ({
    value: r,
    ...ROLE_META[r],
  }),
);

const EXPIRY_OPTIONS: readonly SelectOption<string>[] = [
  { value: '24', label: 'Expires in 24h' },
  { value: '168', label: 'Expires in 7d' },
  { value: '', label: 'No expiry' },
];

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard API needs a secure context; fall back to a temporary textarea.
    try {
      const el = document.createElement('textarea');
      el.value = text;
      el.setAttribute('readonly', '');
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(el);
      return ok;
    } catch {
      return false;
    }
  }
}

export function ShareDialog({ docId, open, onOpenChange }: ShareDialogProps) {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [copied, setCopied] = useState(false);
  /** The link waiting for the owner to choose how to revoke it. */
  const [revoking, setRevoking] = useState<string | null>(null);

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
    mutationFn: ({ linkId, removeMembers }: { linkId: string; removeMembers: boolean }) =>
      api.revokeShareLink(docId, linkId, removeMembers),
    onSuccess: () => {
      setRevoking(null);
      void queryClient.invalidateQueries({ queryKey: ['doc-permissions', docId] });
      void queryClient.invalidateQueries({ queryKey: ['doc-share-links', docId] });
      notify('Share link revoked', 'info');
    },
    onError: (err) => {
      notify(err instanceof ApiClientError ? err.message : 'Failed to revoke link', 'error');
    },
  });

  async function copyLink(url: string) {
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      notify('Copied share link', 'success');
    } else {
      notify('Could not copy automatically. Select the link and copy it manually.', 'error');
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Share document"
      description="Invite people by email or create a share link. Role changes take effect live."
      className="max-w-xl"
    >
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!email.trim()) return;
          grantMutation.mutate({ email: email.trim(), role: inviteRole });
        }}
      >
        <Input
          type="email"
          required
          placeholder="colleague@example.com"
          aria-label="Invite by email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="h-9"
        />
        <div className="flex gap-2">
          <Select
            label="Invite role"
            value={inviteRole}
            onChange={setInviteRole}
            options={ROLE_OPTIONS}
            className="min-w-[118px]"
            menuClassName="min-w-[210px]"
          />
          <Button
            type="submit"
            variant="primary"
            icon={<UserPlus className="h-4 w-4" />}
            loading={grantMutation.isPending}
            disabled={!email.trim()}
          >
            Invite
          </Button>
        </div>
      </form>

      <div className="mt-6">
        <h3 className="text-xs font-semibold text-muted">People with access</h3>
        {permsLoading ? (
          <div className="mt-2 h-12 animate-pulse rounded-xl bg-subtle" />
        ) : permissionsData && permissionsData.length > 0 ? (
          <ul className="mt-2 divide-y divide-line rounded-2xl border border-line bg-surface">
            {permissionsData.map((p) => {
              const isSelf = p.userId === user?.id;
              return (
                <li key={p.userId} className="flex items-center gap-3 px-3 py-2.5">
                  <Avatar name={p.name} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">
                      {p.name}{' '}
                      {isSelf ? (
                        <span className="text-xs font-normal text-muted">(you)</span>
                      ) : null}
                    </div>
                    <div className="truncate text-xs text-muted">{p.email}</div>
                  </div>
                  <Select
                    size="sm"
                    label={`Role for ${p.email}`}
                    value={p.role}
                    disabled={isSelf}
                    align="end"
                    onChange={(role) => updateMutation.mutate({ userId: p.userId, role })}
                    options={ROLE_OPTIONS}
                    className="min-w-[106px]"
                    menuClassName="min-w-[210px]"
                  />
                  <IconButton
                    label={`Revoke ${p.email}`}
                    disabled={isSelf}
                    onClick={() => revokeMutation.mutate(p.userId)}
                    className="hover:bg-danger-soft hover:text-danger"
                  >
                    <Trash2 className="h-4 w-4" />
                  </IconButton>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-2 rounded-2xl border border-dashed border-line-strong p-3 text-xs text-muted">
            No per-document overrides yet. Workspace members inherit their workspace role.
          </p>
        )}
      </div>

      <div className="mt-6 border-t border-line pt-5">
        <h3 className="text-xs font-semibold text-muted">Share links</h3>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Select
            label="Share link role"
            value={linkRole}
            onChange={setLinkRole}
            options={LINK_ROLE_OPTIONS}
            className="min-w-[118px]"
            menuClassName="min-w-[210px]"
          />
          <Select
            label="Share link expiry"
            value={expiresInHours}
            onChange={setExpiresInHours}
            options={EXPIRY_OPTIONS}
            className="min-w-[140px]"
          />
          <Button
            icon={<Link2 className="h-4 w-4" />}
            loading={createLinkMutation.isPending}
            onClick={() => createLinkMutation.mutate()}
          >
            Create link
          </Button>
        </div>

        {latestCreatedUrl && (
          <div className="mt-3 flex items-center gap-2 rounded-2xl bg-success-soft p-2 pl-3 text-xs animate-fade-in">
            <input
              readOnly
              aria-label="New share link"
              value={latestCreatedUrl}
              onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 bg-transparent font-mono text-success focus:outline-none"
            />
            <Button
              size="sm"
              variant="primary"
              icon={copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              onClick={() => void copyLink(latestCreatedUrl)}
            >
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        )}

        {linksLoading ? (
          <div className="mt-3 h-9 animate-pulse rounded-lg bg-subtle" />
        ) : linksData && linksData.length > 0 ? (
          <ul className="mt-3 space-y-1.5">
            {linksData.map((link) => (
              <li
                key={link.id}
                className="flex items-center justify-between rounded-xl border border-line px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-medium capitalize">{link.role}</span> link
                  <span className="ml-2 text-muted">
                    {link.expiresAt
                      ? `expires ${new Date(link.expiresAt).toLocaleDateString()}`
                      : 'never expires'}
                  </span>
                </div>
                {revoking === link.id ? (
                  <div role="group" aria-label="Revoke link" className="flex flex-wrap gap-1">
                    {[
                      { label: 'Revoke only', removeMembers: false },
                      { label: 'Also remove joiners', removeMembers: true },
                    ].map(({ label, removeMembers }) => (
                      <Button
                        key={label}
                        type="button"
                        variant="ghost"
                        disabled={revokeLinkMutation.isPending}
                        onClick={() =>
                          revokeLinkMutation.mutate({ linkId: link.id, removeMembers })
                        }
                        className="h-7 px-2.5 text-xs text-danger hover:bg-danger-soft hover:text-danger"
                      >
                        {label}
                      </Button>
                    ))}
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setRevoking(null)}
                      className="h-7 px-2.5 text-xs"
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setRevoking(link.id)}
                    className="h-7 px-2.5 text-xs text-danger hover:bg-danger-soft hover:text-danger"
                  >
                    Revoke
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Modal>
  );
}
