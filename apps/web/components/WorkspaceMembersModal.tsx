'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { ROLES, type Role } from '@collabdocs/shared';
import { api, ApiClientError, type ApiWorkspace } from '@/lib/api';
import { useAuth } from './AuthProvider';
import { useToast } from './ToastProvider';
import { Avatar, Badge, Button, IconButton, Input, Modal, Select, type SelectOption } from './ui';
import { isOwnerRole } from './WorkspaceProvider';

const ROLE_OPTIONS: readonly SelectOption<Role>[] = ROLES.map((r) => ({
  value: r,
  label: r.charAt(0).toUpperCase() + r.slice(1),
}));

function errText(err: unknown, fallback: string): string {
  return err instanceof ApiClientError ? err.message : fallback;
}

export function WorkspaceMembersModal({
  workspace,
  open,
  onOpenChange,
}: {
  workspace: ApiWorkspace | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { user } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('editor');
  const workspaceId = workspace?.id ?? '';
  const isOwner = isOwnerRole(workspace?.role);

  const { data: members = [], isLoading } = useQuery({
    queryKey: ['workspace-members', workspaceId],
    queryFn: async () => (await api.listWorkspaceMembers(workspaceId)).members,
    enabled: open && Boolean(workspaceId),
  });

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ['workspace-members', workspaceId] });

  const inviteMutation = useMutation({
    mutationFn: (input: { email: string; role: Role }) =>
      api.inviteWorkspaceMember(workspaceId, input),
    onSuccess: (res) => {
      setEmail('');
      void refresh();
      notify(`Added ${res.member.email} to ${workspace?.name ?? 'workspace'}`, 'success');
    },
    onError: (err) => notify(errText(err, 'Failed to invite member'), 'error'),
  });

  const updateRoleMutation = useMutation({
    mutationFn: (input: { userId: string; role: Role }) =>
      api.updateWorkspaceMemberRole(workspaceId, input.userId, input.role),
    onSuccess: () => {
      void refresh();
      notify('Member role updated', 'success');
    },
    onError: (err) => notify(errText(err, 'Failed to update role'), 'error'),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) => api.removeWorkspaceMember(workspaceId, userId),
    onSuccess: () => {
      void refresh();
      notify('Member removed', 'info');
    },
    onError: (err) => notify(errText(err, 'Failed to remove member'), 'error'),
  });

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={workspace ? `${workspace.name} members` : 'Workspace members'}
      description="Manage who can access and collaborate in this workspace."
      className="max-w-xl"
    >
      {isOwner ? (
        <form
          className="mb-5 flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            const target = email.trim();
            if (!target || !workspaceId) return;
            inviteMutation.mutate({ email: target, role });
          }}
        >
          <Input
            type="email"
            required
            placeholder="teammate@example.com"
            aria-label="Member email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-9"
          />
          <div className="flex gap-2">
            <Select
              label="Member role"
              value={role}
              onChange={setRole}
              options={ROLE_OPTIONS}
              className="min-w-[118px]"
            />
            <Button
              type="submit"
              variant="primary"
              icon={<UserPlus className="h-4 w-4" />}
              loading={inviteMutation.isPending}
              disabled={!email.trim()}
            >
              Invite
            </Button>
          </div>
        </form>
      ) : null}

      {isLoading ? (
        <div className="space-y-2">
          <div className="h-12 animate-pulse rounded-xl bg-subtle" />
          <div className="h-12 animate-pulse rounded-xl bg-subtle" />
        </div>
      ) : members.length > 0 ? (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {members.map((m) => {
            const isSelf = m.userId === user?.id;
            return (
              <li key={m.userId} className="flex items-center gap-3 px-3 py-2.5">
                <Avatar name={m.name} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">
                    {m.name}{' '}
                    {isSelf ? <span className="text-xs font-normal text-muted">(you)</span> : null}
                  </div>
                  <div className="truncate text-xs text-muted">{m.email}</div>
                </div>
                {isOwner ? (
                  <>
                    <Select
                      size="sm"
                      align="end"
                      label={`Workspace role for ${m.email}`}
                      value={m.role}
                      disabled={isSelf || updateRoleMutation.isPending}
                      onChange={(nextRole) =>
                        updateRoleMutation.mutate({ userId: m.userId, role: nextRole })
                      }
                      options={ROLE_OPTIONS}
                      className="min-w-[106px]"
                    />
                    <IconButton
                      label={`Remove ${m.email}`}
                      size="sm"
                      tone="danger"
                      disabled={isSelf || removeMutation.isPending}
                      onClick={() => removeMutation.mutate(m.userId)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  </>
                ) : (
                  <Badge tone={m.role === 'owner' ? 'brand' : 'neutral'}>{m.role}</Badge>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-line-strong p-4 text-center text-xs text-muted">
          No members found.
        </p>
      )}
    </Modal>
  );
}
