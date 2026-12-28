import type { Role } from './constants.js';

/**
 * The one rule for combining a per-document grant with a workspace role. A grant overrides the
 * workspace role, except that workspace owners always stay owners, so nobody can lock them out.
 */
export function resolveDocRole(
  docRole: Role | null | undefined,
  workspaceRole: Role | null | undefined,
): Role | null {
  if (workspaceRole === 'owner') return 'owner';
  return docRole ?? workspaceRole ?? null;
}
