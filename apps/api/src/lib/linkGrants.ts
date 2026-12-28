/** The grant to store when someone joins through a share link. */
export function grantFromLink(
  existing: { role: string; shareLinkId: string | null; roleBeforeLink: string | null } | null,
  link: { id: string; role: string },
) {
  return {
    role: link.role,
    shareLinkId: link.id,
    // What they were given by hand, which revoking the link must not take away.
    roleBeforeLink: existing?.shareLinkId ? existing.roleBeforeLink : (existing?.role ?? null),
  };
}

/** A grant made or edited by an owner no longer belongs to any link. */
export const MANUAL_GRANT = { shareLinkId: null, roleBeforeLink: null };
