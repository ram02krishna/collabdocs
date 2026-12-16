export const WS_MESSAGE_TYPE = {
  SYNC: 0,
  AWARENESS: 1,
  CONTROL: 3,
  CANVAS: 4,
} as const;

export type WsMessageType = (typeof WS_MESSAGE_TYPE)[keyof typeof WS_MESSAGE_TYPE];

export const WS_CLOSE_CODE = {
  GOING_AWAY: 1001,
  MESSAGE_TOO_BIG: 1009,
  INTERNAL_ERROR: 1011,
  SLOW_CONSUMER: 1013,
  UNAUTHENTICATED: 4401,
  FORBIDDEN: 4403,
  NOT_FOUND: 4404,
  RATE_LIMITED: 4408,
} as const;

export type WsCloseCode = (typeof WS_CLOSE_CODE)[keyof typeof WS_CLOSE_CODE];

export const ROLES = ['owner', 'editor', 'commenter', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_RANK: Record<Role, number> = {
  viewer: 1,
  commenter: 2,
  editor: 3,
  owner: 4,
};

export function hasAtLeastRole(actual: Role | null | undefined, required: Role): boolean {
  if (!actual) return false;
  return ROLE_RANK[actual] >= ROLE_RANK[required];
}

export function bestRole(a: Role | null | undefined, b: Role | null | undefined): Role | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return ROLE_RANK[a] >= ROLE_RANK[b] ? a : b;
}

export function canEditRole(role: Role | null | undefined): boolean {
  return hasAtLeastRole(role, 'editor');
}

export function canCommentRole(role: Role | null | undefined): boolean {
  return hasAtLeastRole(role, 'commenter');
}

export const DOC_TYPES = ['doc', 'canvas'] as const;
export type DocType = (typeof DOC_TYPES)[number];

export const VERSION_KINDS = ['auto', 'manual'] as const;
export type VersionKind = (typeof VERSION_KINDS)[number];
