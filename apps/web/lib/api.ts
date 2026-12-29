import { z } from 'zod';
import { docTypeSchema, roleSchema, type Role } from '@collabdocs/shared';
import { getWebEnv } from './env';

export const userSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string(),
  hasPassword: z.boolean().optional(),
  emailVerified: z.boolean().optional(),
  googleLinked: z.boolean().optional(),
  googleEmail: z.string().nullable().optional(),
  avatarUrl: z.string().nullable().optional(),
});
export type ApiUser = z.infer<typeof userSchema>;

export const authConfigSchema = z.object({
  googleEnabled: z.boolean(),
  googleClientId: z.string().nullable(),
});
export type AuthConfig = z.infer<typeof authConfigSchema>;

export const otpInitResponseSchema = z.object({
  ok: z.boolean(),
  email: z.string().email().optional(),
  requiresOtp: z.boolean().optional(),
  expiresInSeconds: z.number(),
  cooldownSeconds: z.number(),
});
export type OtpInitResponse = z.infer<typeof otpInitResponseSchema>;

export const workspaceSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  ownerId: z.string().uuid(),
  createdAt: z.string(),
  role: roleSchema,
});
export type ApiWorkspace = z.infer<typeof workspaceSchema>;

export const documentSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  parentId: z.string().uuid().nullable(),
  title: z.string(),
  type: docTypeSchema,
  createdBy: z.string().uuid(),
  createdAt: z.string(),
  updatedAt: z.string(),
  role: roleSchema.optional(),
});
export type ApiDocument = z.infer<typeof documentSchema>;

export const wsTicketSchema = z.object({
  ticket: z.string(),
  url: z.string(),
  role: roleSchema,
});
export type WsTicketResponse = z.infer<typeof wsTicketSchema>;

export const versionSummarySchema = z.object({
  id: z.string().uuid(),
  docId: z.string().uuid(),
  kind: z.enum(['auto', 'manual']),
  label: z.string().nullable(),
  createdBy: z.string().uuid().nullable(),
  createdAt: z.string(),
});
export type ApiVersionSummary = z.infer<typeof versionSummarySchema>;

export const versionDetailSchema = versionSummarySchema.extend({
  stateBase64: z.string(),
  plainText: z.string(),
  shapeCount: z.number().int().nonnegative().default(0),
});
export type ApiVersionDetail = z.infer<typeof versionDetailSchema>;

export const docPermissionSchema = z.object({
  userId: z.string().uuid(),
  email: z.string().email(),
  name: z.string(),
  role: roleSchema,
});
export type ApiDocPermission = z.infer<typeof docPermissionSchema>;
export type ApiWorkspaceMember = ApiDocPermission;

export const shareLinkSchema = z.object({
  id: z.string().uuid(),
  docId: z.string().uuid(),
  role: roleSchema,
  expiresAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type ApiShareLink = z.infer<typeof shareLinkSchema>;

export const commentAnchorSchema = z.object({
  start: z.unknown(),
  end: z.unknown(),
  quote: z.string().optional(),
});
export type ApiCommentAnchor = z.infer<typeof commentAnchorSchema>;

export const commentSchema = z.object({
  id: z.string().uuid(),
  docId: z.string().uuid(),
  parentId: z.string().uuid().nullable(),
  authorId: z.string().uuid(),
  authorName: z.string().optional(),
  authorEmail: z.string().optional(),
  body: z.string(),
  anchor: commentAnchorSchema.nullable(),
  resolvedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type ApiComment = z.infer<typeof commentSchema>;

export const searchResultSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  title: z.string(),
  type: docTypeSchema,
  updatedAt: z.string(),
  rank: z.number(),
  snippet: z.string(),
});
export type ApiSearchResult = z.infer<typeof searchResultSchema>;

const apiErrorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});

export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

const TOKEN_STORAGE_KEY = 'collabdocs-access-token';

let memoryAccessToken: string | null = null;

export function getAccessToken(): string | null {
  if (memoryAccessToken) return memoryAccessToken;
  if (typeof window === 'undefined') return null;
  try {
    memoryAccessToken = sessionStorage.getItem(TOKEN_STORAGE_KEY);
    return memoryAccessToken;
  } catch {
    return null;
  }
}

export function setAccessToken(token: string | null): void {
  memoryAccessToken = token;
  if (typeof window === 'undefined') return;
  try {
    if (token) sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    else sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // storage unavailable
  }
}

let refreshPromise: Promise<boolean> | null = null;

async function tryRefresh(baseUrl: string, fetchImpl: typeof fetch): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetchImpl(`${baseUrl}/api/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
          },
        });
        if (!res.ok) return false;
        try {
          const raw = (await res.json()) as { accessToken?: unknown };
          if (typeof raw.accessToken === 'string' && raw.accessToken.length > 0) {
            setAccessToken(raw.accessToken);
          }
        } catch {
          // ignore parse error; cookie rotation still succeeded
        }
        return true;
      } catch {
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export interface RequestOptions<TSchema extends z.ZodTypeAny> {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  schema: TSchema;
  skipAuthRefresh?: boolean;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

export async function apiRequest<TSchema extends z.ZodTypeAny>(
  path: string,
  options: RequestOptions<TSchema>,
): Promise<z.infer<TSchema>> {
  const baseUrl = options.baseUrl ?? getWebEnv().NEXT_PUBLIC_API_URL;
  const fetchImpl = options.fetchImpl ?? fetch;
  const method = options.method ?? 'GET';

  const makeRequest = async () => {
    const token = getAccessToken();
    try {
      return await fetchImpl(`${baseUrl}${path}`, {
        method,
        credentials: 'include',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });
    } catch (err) {
      if (err instanceof TypeError) {
        throw new ApiClientError(
          'Unable to connect to the service. Please try again shortly.',
          0,
          'NETWORK_ERROR',
        );
      }
      throw err;
    }
  };

  let res = await makeRequest();

  const isAuthEndpoint =
    path.startsWith('/api/auth/login') ||
    path.startsWith('/api/auth/register') ||
    path.startsWith('/api/auth/forgot-password') ||
    path === '/api/auth/google' ||
    path.startsWith('/api/auth/config') ||
    path.startsWith('/api/auth/logout') ||
    path.startsWith('/api/auth/refresh');

  if (res.status === 401 && !options.skipAuthRefresh && !isAuthEndpoint) {
    const refreshed = await tryRefresh(baseUrl, fetchImpl);
    if (refreshed) {
      res = await makeRequest();
    }
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code = 'HTTP_ERROR';
    let details: unknown;
    try {
      const raw = await res.json();
      const parsedErr = apiErrorBodySchema.safeParse(raw);
      if (parsedErr.success) {
        message = parsedErr.data.error.message;
        code = parsedErr.data.error.code;
        details = parsedErr.data.error.details;
      }
    } catch {
      // Non-JSON error response
    }
    throw new ApiClientError(message, res.status, code, details);
  }

  if (res.status === 204) {
    return options.schema.parse(undefined);
  }

  const json = await res.json();
  return options.schema.parse(json);
}

const voidSchema = z.undefined();
const userResponseSchema = z.object({
  user: userSchema,
  accessToken: z.string().optional(),
});
const workspacesResponseSchema = z.object({ workspaces: z.array(workspaceSchema) });
const workspaceResponseSchema = z.object({ workspace: workspaceSchema });
const documentsResponseSchema = z.object({ documents: z.array(documentSchema) });
const documentDetailResponseSchema = z.object({
  document: documentSchema,
  role: roleSchema,
});
const documentUpdateResponseSchema = z.object({ document: documentSchema });

export const api = {
  me: () => apiRequest('/api/auth/me', { schema: userResponseSchema }),
  updateProfile: (input: { name: string }) =>
    apiRequest('/api/auth/me', {
      method: 'PATCH',
      body: input,
      schema: userResponseSchema,
    }),
  revokeOtherSessions: () =>
    apiRequest('/api/auth/sessions/revoke-others', {
      method: 'POST',
      schema: z.object({ ok: z.boolean(), revokedCount: z.number() }),
    }),
  authConfig: () => apiRequest('/api/auth/config', { schema: authConfigSchema }),
  login: (input: { email: string; password: string }) =>
    apiRequest('/api/auth/login', {
      method: 'POST',
      body: input,
      schema: userResponseSchema,
    }),
  register: (input: { email: string; name: string; password: string }) =>
    apiRequest('/api/auth/register', {
      method: 'POST',
      body: input,
      schema: otpInitResponseSchema,
    }),
  resendRegisterOtp: (input: { email: string }) =>
    apiRequest('/api/auth/register/resend', {
      method: 'POST',
      body: input,
      schema: otpInitResponseSchema,
    }),
  verifyRegisterOtp: (input: { email: string; code: string }) =>
    apiRequest('/api/auth/register/verify', {
      method: 'POST',
      body: input,
      schema: userResponseSchema,
    }),
  googleAuth: (input: { credential: string }) =>
    apiRequest('/api/auth/google', {
      method: 'POST',
      body: input,
      schema: userResponseSchema,
    }),
  linkGoogle: (input: { credential: string }) =>
    apiRequest('/api/auth/google/link', {
      method: 'POST',
      body: input,
      schema: userResponseSchema,
    }),
  unlinkGoogle: () =>
    apiRequest('/api/auth/google/unlink', {
      method: 'POST',
      schema: userResponseSchema,
    }),
  forgotPassword: (input: { email: string }) =>
    apiRequest('/api/auth/forgot-password', {
      method: 'POST',
      body: input,
      schema: otpInitResponseSchema,
    }),
  verifyResetOtp: (input: { email: string; code: string }) =>
    apiRequest('/api/auth/forgot-password/verify', {
      method: 'POST',
      body: input,
      schema: z.object({ ok: z.boolean(), verified: z.boolean() }),
    }),
  resetPassword: (input: { email: string; code: string; newPassword: string }) =>
    apiRequest('/api/auth/forgot-password/reset', {
      method: 'POST',
      body: input,
      schema: z.object({ ok: z.boolean() }),
    }),
  changePassword: (input: { currentPassword?: string; newPassword: string }) =>
    apiRequest('/api/auth/change-password', {
      method: 'POST',
      body: input,
      schema: userResponseSchema,
    }),
  logout: () =>
    apiRequest('/api/auth/logout', {
      method: 'POST',
      schema: voidSchema,
    }),

  listWorkspaces: () => apiRequest('/api/workspaces', { schema: workspacesResponseSchema }),
  createWorkspace: (input: { name: string }) =>
    apiRequest('/api/workspaces', {
      method: 'POST',
      body: input,
      schema: workspaceResponseSchema,
    }),
  renameWorkspace: (id: string, input: { name: string }) =>
    apiRequest(`/api/workspaces/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
      schema: workspaceResponseSchema,
    }),
  deleteWorkspace: (id: string) =>
    apiRequest(`/api/workspaces/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      schema: voidSchema,
    }),
  listWorkspaceMembers: (workspaceId: string) =>
    apiRequest(`/api/workspaces/${encodeURIComponent(workspaceId)}/members`, {
      schema: z.object({ members: z.array(docPermissionSchema) }),
    }),
  inviteWorkspaceMember: (workspaceId: string, input: { email: string; role: Role }) =>
    apiRequest(`/api/workspaces/${encodeURIComponent(workspaceId)}/members`, {
      method: 'POST',
      body: input,
      schema: z.object({ member: docPermissionSchema }),
    }),
  updateWorkspaceMemberRole: (workspaceId: string, userId: string, role: Role) =>
    apiRequest(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`,
      {
        method: 'PATCH',
        body: { role },
        schema: z.object({ userId: z.string().uuid(), role: roleSchema }),
      },
    ),
  removeWorkspaceMember: (workspaceId: string, userId: string) =>
    apiRequest(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`,
      {
        method: 'DELETE',
        schema: voidSchema,
      },
    ),

  listDocuments: (workspaceId?: string) =>
    apiRequest(
      workspaceId ? `/api/docs?workspaceId=${encodeURIComponent(workspaceId)}` : '/api/docs',
      { schema: documentsResponseSchema },
    ),
  /** Documents other people shared with me from workspaces I am not a member of. */
  listSharedDocuments: () =>
    apiRequest('/api/docs?scope=shared', { schema: documentsResponseSchema }),
  listTrashedDocuments: (workspaceId?: string) =>
    apiRequest(
      workspaceId
        ? `/api/docs?scope=trash&workspaceId=${encodeURIComponent(workspaceId)}`
        : '/api/docs?scope=trash',
      { schema: documentsResponseSchema },
    ),
  createDocument: (input: {
    workspaceId: string;
    title: string;
    type?: 'doc' | 'canvas';
    parentId?: string | null;
  }) =>
    apiRequest('/api/docs', {
      method: 'POST',
      body: input,
      schema: documentDetailResponseSchema,
    }),
  getDocument: (id: string) =>
    apiRequest(`/api/docs/${encodeURIComponent(id)}`, { schema: documentDetailResponseSchema }),
  renameDocument: (id: string, input: { title: string }) =>
    apiRequest(`/api/docs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
      schema: documentUpdateResponseSchema,
    }),
  deleteDocument: (id: string) =>
    apiRequest(`/api/docs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      schema: voidSchema,
    }),
  permanentDeleteDocument: (id: string) =>
    apiRequest(`/api/docs/${encodeURIComponent(id)}?permanent=true`, {
      method: 'DELETE',
      schema: voidSchema,
    }),
  restoreDocument: (id: string) =>
    apiRequest(`/api/docs/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
      schema: z.object({}).passthrough(),
    }),
  mintWsTicket: (id: string) =>
    apiRequest(`/api/docs/${encodeURIComponent(id)}/ws-ticket`, {
      method: 'POST',
      schema: wsTicketSchema,
    }),

  listVersions: (docId: string) =>
    apiRequest(`/api/docs/${encodeURIComponent(docId)}/versions`, {
      schema: z.object({ versions: z.array(versionSummarySchema) }),
    }),
  getVersion: (docId: string, versionId: string) =>
    apiRequest(`/api/docs/${encodeURIComponent(docId)}/versions/${encodeURIComponent(versionId)}`, {
      schema: z.object({ version: versionDetailSchema }),
    }),
  createVersion: (docId: string, input: { label: string }) =>
    apiRequest(`/api/docs/${encodeURIComponent(docId)}/versions`, {
      method: 'POST',
      body: input,
      schema: z.object({ version: versionSummarySchema }),
    }),
  restoreVersion: (docId: string, versionId: string) =>
    apiRequest(
      `/api/docs/${encodeURIComponent(docId)}/versions/${encodeURIComponent(versionId)}/restore`,
      {
        method: 'POST',
        schema: z.object({ ok: z.boolean(), versionId: z.string().uuid() }),
      },
    ),

  summarizeDocument: (docId: string) =>
    apiRequest(`/api/docs/${encodeURIComponent(docId)}/summarize`, {
      method: 'POST',
      schema: z.object({
        summary: z.string(),
        keyPoints: z.array(z.string()),
        truncated: z.boolean(),
      }),
    }),

  askWorkspace: (question: string) =>
    apiRequest('/api/ask', {
      method: 'POST',
      body: { question },
      schema: z.object({
        answer: z.string(),
        sources: z.array(z.object({ docId: z.string().uuid(), title: z.string() })),
      }),
    }),

  generateDiagram: (docId: string, prompt: string) =>
    apiRequest(`/api/docs/${encodeURIComponent(docId)}/diagram`, {
      method: 'POST',
      body: { prompt },
      schema: z.object({
        nodes: z.array(
          z.object({
            id: z.string(),
            label: z.string(),
            kind: z.enum(['rect', 'diamond', 'ellipse']),
          }),
        ),
        edges: z.array(z.object({ source: z.string(), target: z.string(), label: z.string() })),
      }),
    }),

  listPermissions: (docId: string) =>
    apiRequest(`/api/docs/${encodeURIComponent(docId)}/permissions`, {
      schema: z.object({ permissions: z.array(docPermissionSchema) }),
    }),
  grantPermission: (
    docId: string,
    input: { email: string; role: 'owner' | 'editor' | 'commenter' | 'viewer' },
  ) =>
    apiRequest(`/api/docs/${encodeURIComponent(docId)}/permissions`, {
      method: 'POST',
      body: input,
      schema: z.object({ permission: docPermissionSchema }),
    }),
  updatePermission: (
    docId: string,
    userId: string,
    input: { role: 'owner' | 'editor' | 'commenter' | 'viewer' },
  ) =>
    apiRequest(`/api/docs/${encodeURIComponent(docId)}/permissions/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: input,
      schema: z.object({
        permission: z.object({
          docId: z.string().uuid(),
          userId: z.string().uuid(),
          role: roleSchema,
        }),
      }),
    }),
  revokePermission: (docId: string, userId: string) =>
    apiRequest(`/api/docs/${encodeURIComponent(docId)}/permissions/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
      schema: voidSchema,
    }),

  listShareLinks: (docId: string) =>
    apiRequest(`/api/docs/${encodeURIComponent(docId)}/share-links`, {
      schema: z.object({ shareLinks: z.array(shareLinkSchema) }),
    }),
  createShareLink: (
    docId: string,
    input: { role: 'owner' | 'editor' | 'commenter' | 'viewer'; expiresInHours?: number },
  ) =>
    apiRequest(`/api/docs/${encodeURIComponent(docId)}/share-links`, {
      method: 'POST',
      body: input,
      schema: z.object({ shareLink: shareLinkSchema, token: z.string() }),
    }),
  revokeShareLink: (docId: string, linkId: string, removeMembers = false) =>
    apiRequest(
      `/api/docs/${encodeURIComponent(docId)}/share-links/${encodeURIComponent(linkId)}?removeMembers=${removeMembers}`,
      {
        method: 'DELETE',
        schema: voidSchema,
      },
    ),
  redeemShareLink: (token: string) =>
    apiRequest(`/api/share-links/${encodeURIComponent(token)}/redeem`, {
      method: 'POST',
      schema: z.object({ docId: z.string().uuid(), role: roleSchema }),
    }),

  presignUpload: (input: {
    docId: string;
    mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
    sizeBytes: number;
  }) =>
    apiRequest('/api/uploads/presign', {
      method: 'POST',
      body: input,
      schema: z.object({
        assetId: z.string().uuid().optional(),
        objectKey: z.string(),
        uploadUrl: z.string().url(),
      }),
    }),
  resolveUploadUrl: (docId: string, key: string) =>
    apiRequest(
      `/api/uploads/resolve?docId=${encodeURIComponent(docId)}&key=${encodeURIComponent(key)}`,
      {
        schema: z.object({ url: z.string().url() }),
      },
    ),

  listComments: (docId: string) =>
    apiRequest(`/api/docs/${encodeURIComponent(docId)}/comments`, {
      schema: z.object({ comments: z.array(commentSchema) }),
    }),
  createComment: (
    docId: string,
    input: { body: string; parentId?: string | null; anchor?: ApiCommentAnchor | null },
  ) =>
    apiRequest(`/api/docs/${encodeURIComponent(docId)}/comments`, {
      method: 'POST',
      body: input,
      schema: z.object({ comment: commentSchema }),
    }),
  resolveComment: (docId: string, commentId: string) =>
    apiRequest(
      `/api/docs/${encodeURIComponent(docId)}/comments/${encodeURIComponent(commentId)}/resolve`,
      {
        method: 'POST',
        schema: z.object({ comment: commentSchema }),
      },
    ),

  search: (q: string) =>
    apiRequest(`/api/search?q=${encodeURIComponent(q)}`, {
      schema: z.object({ results: z.array(searchResultSchema) }),
    }),
};

/** For bodies and replies that `apiRequest` cannot handle, with the same auth refresh. */
async function postWithAuth(
  path: string,
  init: { contentType: string; body: BodyInit; signal?: AbortSignal },
): Promise<Response> {
  const baseUrl = getWebEnv().NEXT_PUBLIC_API_URL;
  const send = () => {
    const token = getAccessToken();
    return fetch(`${baseUrl}${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': init.contentType,
        'X-Requested-With': 'XMLHttpRequest',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: init.body,
      signal: init.signal,
    });
  };

  let res = await send();
  if (res.status === 401 && (await tryRefresh(baseUrl, fetch))) res = await send();
  if (!res.ok) {
    const parsed = apiErrorBodySchema.safeParse(await res.json().catch(() => null));
    throw new ApiClientError(
      parsed.success ? parsed.data.error.message : `Request failed (${res.status})`,
      res.status,
      parsed.success ? parsed.data.error.code : 'HTTP_ERROR',
    );
  }
  return res;
}

export async function importPdf(workspaceId: string, file: File): Promise<string> {
  const res = await postWithAuth(`/api/import/pdf?workspaceId=${encodeURIComponent(workspaceId)}`, {
    contentType: 'application/pdf',
    body: file,
  });
  return z.object({ docId: z.string().uuid() }).parse(await res.json()).docId;
}

export type RewriteAction = 'improve' | 'shorten' | 'expand' | 'grammar' | 'translate' | 'actions';

/** Calls the rewrite endpoint and reports the text so far as each piece arrives. */
export async function streamRewrite(
  docId: string,
  body: { text: string; action: RewriteAction; language?: string },
  onText: (textSoFar: string) => void,
  signal: AbortSignal,
): Promise<void> {
  const res = await postWithAuth(`/api/docs/${encodeURIComponent(docId)}/rewrite`, {
    contentType: 'application/json',
    body: JSON.stringify(body),
    signal,
  });
  if (!res.body) throw new ApiClientError('The AI request failed', res.status, 'HTTP_ERROR');

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      text += value;
      onText(text);
    }
  } finally {
    reader.releaseLock();
  }
}
