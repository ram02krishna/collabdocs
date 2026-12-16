import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { Router, type RequestHandler } from 'express';
import * as Y from 'yjs';
import { z } from 'zod';
import {
  appendUpdate,
  comments,
  docPermissions,
  docVersions,
  documents,
  getEffectiveRole,
  loadDocState,
  shareLinks,
  users,
  workspaceMembers,
  type Database,
} from '@collabdocs/db';
import {
  AppError,
  docTypeSchema,
  extractPlainTextFromYDoc,
  hasAtLeastRole,
  publishControlEvent,
  restoreDocContentFromState,
  roleSchema,
  type PubSub,
  type Role,
} from '@collabdocs/shared';
import type { ApiConfig } from '../config.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { generateOpaqueToken, hashToken, signWsTicket } from '../lib/tokens.js';
import { getAuthUser } from '../middleware/auth.js';
import { validateBody, validateParams } from '../middleware/validate.js';

const docIdParam = z.object({ id: z.string().uuid() });
const docPermParam = z.object({ id: z.string().uuid(), userId: z.string().uuid() });
const docShareLinkParam = z.object({ id: z.string().uuid(), linkId: z.string().uuid() });
const docVersionParam = z.object({ id: z.string().uuid(), vid: z.string().uuid() });
const docCommentParam = z.object({ id: z.string().uuid(), cid: z.string().uuid() });

const createVersionSchema = z.object({
  label: z.string().trim().min(1).max(100),
});

const createCommentSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  parentId: z.string().uuid().nullable().optional(),
  anchor: z
    .object({
      start: z.unknown(),
      end: z.unknown(),
      quote: z.string().max(500).optional(),
    })
    .nullable()
    .optional(),
});

const createDocSchema = z.object({
  workspaceId: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  type: docTypeSchema.default('doc'),
  parentId: z.string().uuid().nullable().optional(),
});

const updateDocSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    parentId: z.string().uuid().nullable().optional(),
  })
  .refine((data) => data.title !== undefined || data.parentId !== undefined, {
    message: 'At least one field must be provided',
  });

const grantPermissionSchema = z
  .object({
    userId: z.string().uuid().optional(),
    email: z.string().trim().email().optional(),
    role: roleSchema,
  })
  .refine((data) => data.userId !== undefined || data.email !== undefined, {
    message: 'Either userId or email is required',
  });

const updatePermissionSchema = z.object({
  role: roleSchema,
});

const createShareLinkSchema = z.object({
  role: roleSchema.default('viewer'),
  expiresInHours: z
    .number()
    .int()
    .positive()
    .max(24 * 365)
    .optional(),
});

export interface DocumentsRouterDeps {
  db: Database;
  config: ApiConfig;
  pubsub: PubSub;
  requireAuth: RequestHandler;
}

export function createDocumentsRouter(deps: DocumentsRouterDeps): Router {
  const { db, config, pubsub, requireAuth } = deps;
  const router = Router();
  router.use(requireAuth);

  async function requireDocRole(
    userId: string,
    docId: string,
    requiredRole: Role,
  ): Promise<{ role: Role; workspaceId: string }> {
    const [doc] = await db
      .select({
        id: documents.id,
        workspaceId: documents.workspaceId,
        deletedAt: documents.deletedAt,
      })
      .from(documents)
      .where(eq(documents.id, docId))
      .limit(1);

    if (!doc || doc.deletedAt !== null) {
      throw AppError.notFound('Document not found');
    }

    const role = await getEffectiveRole(db, userId, docId);
    if (!hasAtLeastRole(role, requiredRole) || !role) {
      throw AppError.forbidden('Insufficient document permissions');
    }

    return { role, workspaceId: doc.workspaceId };
  }

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const workspaceIdQuery =
        typeof req.query.workspaceId === 'string' && req.query.workspaceId.length > 0
          ? z.string().uuid().safeParse(req.query.workspaceId)
          : null;

      if (workspaceIdQuery && !workspaceIdQuery.success) {
        throw AppError.badRequest('Invalid workspaceId query parameter');
      }

      const memberWorkspaces = await db
        .select({ workspaceId: workspaceMembers.workspaceId, role: workspaceMembers.role })
        .from(workspaceMembers)
        .where(eq(workspaceMembers.userId, user.id));

      const wsRoleMap = new Map<string, Role>();
      for (const m of memberWorkspaces) {
        wsRoleMap.set(m.workspaceId, m.role);
      }

      const explicitPerms = await db
        .select({ docId: docPermissions.docId, role: docPermissions.role })
        .from(docPermissions)
        .where(eq(docPermissions.userId, user.id));

      const docRoleMap = new Map<string, Role>();
      for (const p of explicitPerms) {
        docRoleMap.set(p.docId, p.role);
      }

      const targetWorkspaceIds = workspaceIdQuery
        ? [workspaceIdQuery.data]
        : Array.from(wsRoleMap.keys());

      if (workspaceIdQuery && !wsRoleMap.has(workspaceIdQuery.data)) {
        throw AppError.forbidden('You are not a member of this workspace');
      }

      const wsDocs =
        targetWorkspaceIds.length > 0
          ? await db
              .select({
                id: documents.id,
                workspaceId: documents.workspaceId,
                parentId: documents.parentId,
                title: documents.title,
                type: documents.type,
                createdBy: documents.createdBy,
                createdAt: documents.createdAt,
                updatedAt: documents.updatedAt,
              })
              .from(documents)
              .where(
                and(
                  inArray(documents.workspaceId, targetWorkspaceIds),
                  isNull(documents.deletedAt),
                ),
              )
              .orderBy(desc(documents.updatedAt))
          : [];

      const sharedDocIds = workspaceIdQuery
        ? []
        : Array.from(docRoleMap.keys()).filter((id) => !wsDocs.some((d) => d.id === id));

      const sharedDocs =
        sharedDocIds.length > 0
          ? await db
              .select({
                id: documents.id,
                workspaceId: documents.workspaceId,
                parentId: documents.parentId,
                title: documents.title,
                type: documents.type,
                createdBy: documents.createdBy,
                createdAt: documents.createdAt,
                updatedAt: documents.updatedAt,
              })
              .from(documents)
              .where(and(inArray(documents.id, sharedDocIds), isNull(documents.deletedAt)))
              .orderBy(desc(documents.updatedAt))
          : [];

      const combined = [...wsDocs, ...sharedDocs].map((doc) => ({
        ...doc,
        role: docRoleMap.get(doc.id) ?? wsRoleMap.get(doc.workspaceId) ?? 'viewer',
      }));

      res.status(200).json({ documents: combined });
    }),
  );

  router.post(
    '/',
    validateBody(createDocSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const body = req.body as z.infer<typeof createDocSchema>;

      const [membership] = await db
        .select({ role: workspaceMembers.role })
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.workspaceId, body.workspaceId),
            eq(workspaceMembers.userId, user.id),
          ),
        )
        .limit(1);

      if (!membership || !hasAtLeastRole(membership.role, 'editor')) {
        throw AppError.forbidden('You must be a workspace editor or owner to create documents');
      }

      const [doc] = await db
        .insert(documents)
        .values({
          workspaceId: body.workspaceId,
          parentId: body.parentId ?? null,
          title: body.title,
          type: body.type,
          createdBy: user.id,
          search: sql`to_tsvector('english', ${body.title})`,
        })
        .returning({
          id: documents.id,
          workspaceId: documents.workspaceId,
          parentId: documents.parentId,
          title: documents.title,
          type: documents.type,
          createdBy: documents.createdBy,
          createdAt: documents.createdAt,
          updatedAt: documents.updatedAt,
        });

      res.status(201).json({ document: doc, role: membership.role });
    }),
  );

  router.get(
    '/:id',
    validateParams(docIdParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;
      const { role } = await requireDocRole(user.id, id, 'viewer');

      const [doc] = await db
        .select({
          id: documents.id,
          workspaceId: documents.workspaceId,
          parentId: documents.parentId,
          title: documents.title,
          type: documents.type,
          createdBy: documents.createdBy,
          createdAt: documents.createdAt,
          updatedAt: documents.updatedAt,
        })
        .from(documents)
        .where(eq(documents.id, id))
        .limit(1);

      res.status(200).json({ document: doc, role });
    }),
  );

  router.patch(
    '/:id',
    validateParams(docIdParam),
    validateBody(updateDocSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;
      const body = req.body as z.infer<typeof updateDocSchema>;

      await requireDocRole(user.id, id, 'editor');

      const [updated] = await db
        .update(documents)
        .set({
          ...(body.title !== undefined
            ? {
                title: body.title,
                search: sql`to_tsvector('english', ${body.title} || ' ' || coalesce(${documents.plainText}, ''))`,
              }
            : {}),
          ...(body.parentId !== undefined ? { parentId: body.parentId } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(documents.id, id), isNull(documents.deletedAt)))
        .returning({
          id: documents.id,
          workspaceId: documents.workspaceId,
          parentId: documents.parentId,
          title: documents.title,
          type: documents.type,
          createdBy: documents.createdBy,
          createdAt: documents.createdAt,
          updatedAt: documents.updatedAt,
        });

      res.status(200).json({ document: updated });
    }),
  );

  router.delete(
    '/:id',
    validateParams(docIdParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;

      await requireDocRole(user.id, id, 'owner');

      await db
        .update(documents)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(eq(documents.id, id));

      await publishControlEvent(pubsub, { type: 'doc_deleted', docId: id });
      res.status(204).send();
    }),
  );

  router.post(
    '/:id/restore',
    validateParams(docIdParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;

      const [doc] = await db
        .select({
          id: documents.id,
          workspaceId: documents.workspaceId,
          deletedAt: documents.deletedAt,
        })
        .from(documents)
        .where(eq(documents.id, id))
        .limit(1);

      if (!doc) {
        throw AppError.notFound('Document not found');
      }

      const [docPerm] = await db
        .select({ role: docPermissions.role })
        .from(docPermissions)
        .where(and(eq(docPermissions.docId, id), eq(docPermissions.userId, user.id)))
        .limit(1);

      const [wsPerm] = await db
        .select({ role: workspaceMembers.role })
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.workspaceId, doc.workspaceId),
            eq(workspaceMembers.userId, user.id),
          ),
        )
        .limit(1);

      const effective = docPerm?.role ?? wsPerm?.role ?? null;
      if (!hasAtLeastRole(effective, 'owner')) {
        throw AppError.forbidden('Only document owners can restore deleted documents');
      }

      const [restored] = await db
        .update(documents)
        .set({ deletedAt: null, updatedAt: new Date() })
        .where(eq(documents.id, id))
        .returning({
          id: documents.id,
          workspaceId: documents.workspaceId,
          parentId: documents.parentId,
          title: documents.title,
          type: documents.type,
          createdBy: documents.createdBy,
          createdAt: documents.createdAt,
          updatedAt: documents.updatedAt,
        });

      res.status(200).json({ document: restored });
    }),
  );

  // Document permissions
  router.get(
    '/:id/permissions',
    validateParams(docIdParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;
      await requireDocRole(user.id, id, 'owner');

      const permissions = await db
        .select({
          userId: users.id,
          email: users.email,
          name: users.name,
          role: docPermissions.role,
        })
        .from(docPermissions)
        .innerJoin(users, eq(docPermissions.userId, users.id))
        .where(eq(docPermissions.docId, id));

      res.status(200).json({ permissions });
    }),
  );

  router.post(
    '/:id/permissions',
    validateParams(docIdParam),
    validateBody(grantPermissionSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;
      const body = req.body as z.infer<typeof grantPermissionSchema>;

      await requireDocRole(user.id, id, 'owner');

      const [targetUser] = await db
        .select({ id: users.id, email: users.email, name: users.name })
        .from(users)
        .where(body.userId ? eq(users.id, body.userId) : eq(users.email, body.email!))
        .limit(1);

      if (!targetUser) {
        throw AppError.notFound('Target user not found');
      }

      await db
        .insert(docPermissions)
        .values({ docId: id, userId: targetUser.id, role: body.role })
        .onConflictDoUpdate({
          target: [docPermissions.docId, docPermissions.userId],
          set: { role: body.role },
        });

      await publishControlEvent(pubsub, {
        type: 'role_changed',
        docId: id,
        userId: targetUser.id,
        role: body.role,
      });

      res.status(201).json({
        permission: {
          userId: targetUser.id,
          email: targetUser.email,
          name: targetUser.name,
          role: body.role,
        },
      });
    }),
  );

  router.patch(
    '/:id/permissions/:userId',
    validateParams(docPermParam),
    validateBody(updatePermissionSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id, userId } = req.params as z.infer<typeof docPermParam>;
      const body = req.body as z.infer<typeof updatePermissionSchema>;

      await requireDocRole(user.id, id, 'owner');

      const [target] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (!target) {
        throw AppError.notFound('Target user not found');
      }

      await db
        .insert(docPermissions)
        .values({ docId: id, userId, role: body.role })
        .onConflictDoUpdate({
          target: [docPermissions.docId, docPermissions.userId],
          set: { role: body.role },
        });

      await publishControlEvent(pubsub, {
        type: 'role_changed',
        docId: id,
        userId,
        role: body.role,
      });

      res.status(200).json({ permission: { docId: id, userId, role: body.role } });
    }),
  );

  router.delete(
    '/:id/permissions/:userId',
    validateParams(docPermParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id, userId } = req.params as z.infer<typeof docPermParam>;

      await requireDocRole(user.id, id, 'owner');

      await db
        .delete(docPermissions)
        .where(and(eq(docPermissions.docId, id), eq(docPermissions.userId, userId)));

      await publishControlEvent(pubsub, {
        type: 'access_revoked',
        docId: id,
        userId,
      });

      res.status(204).send();
    }),
  );

  // Share links scoped to a document
  router.get(
    '/:id/share-links',
    validateParams(docIdParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;
      await requireDocRole(user.id, id, 'owner');

      const links = await db
        .select({
          id: shareLinks.id,
          docId: shareLinks.docId,
          role: shareLinks.role,
          expiresAt: shareLinks.expiresAt,
          revokedAt: shareLinks.revokedAt,
          createdAt: shareLinks.createdAt,
        })
        .from(shareLinks)
        .where(and(eq(shareLinks.docId, id), isNull(shareLinks.revokedAt)))
        .orderBy(desc(shareLinks.createdAt));

      res.status(200).json({ shareLinks: links });
    }),
  );

  router.post(
    '/:id/share-links',
    validateParams(docIdParam),
    validateBody(createShareLinkSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;
      const body = req.body as z.infer<typeof createShareLinkSchema>;

      await requireDocRole(user.id, id, 'owner');

      const rawToken = generateOpaqueToken();
      const expiresAt = body.expiresInHours
        ? new Date(Date.now() + body.expiresInHours * 3600 * 1000)
        : null;

      const [link] = await db
        .insert(shareLinks)
        .values({
          docId: id,
          tokenHash: hashToken(rawToken),
          role: body.role,
          expiresAt,
        })
        .returning({
          id: shareLinks.id,
          docId: shareLinks.docId,
          role: shareLinks.role,
          expiresAt: shareLinks.expiresAt,
          revokedAt: shareLinks.revokedAt,
          createdAt: shareLinks.createdAt,
        });

      res.status(201).json({ shareLink: link, token: rawToken });
    }),
  );

  router.delete(
    '/:id/share-links/:linkId',
    validateParams(docShareLinkParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id, linkId } = req.params as z.infer<typeof docShareLinkParam>;

      await requireDocRole(user.id, id, 'owner');

      const [updated] = await db
        .update(shareLinks)
        .set({ revokedAt: new Date() })
        .where(and(eq(shareLinks.id, linkId), eq(shareLinks.docId, id)))
        .returning({ id: shareLinks.id });

      if (!updated) {
        throw AppError.notFound('Share link not found');
      }

      res.status(204).send();
    }),
  );

  // WebSocket single-use ticket
  router.post(
    '/:id/ws-ticket',
    validateParams(docIdParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;
      const { role } = await requireDocRole(user.id, id, 'viewer');

      const { ticket } = await signWsTicket(
        { userId: user.id, docId: id, role },
        config.WS_TICKET_SECRET,
      );

      const url = `${config.WS_PUBLIC_URL}?doc=${encodeURIComponent(id)}&ticket=${encodeURIComponent(ticket)}`;
      res.status(201).json({ ticket, url, role });
    }),
  );

  // Version history
  router.get(
    '/:id/versions',
    validateParams(docIdParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;
      await requireDocRole(user.id, id, 'viewer');

      const versions = await db
        .select({
          id: docVersions.id,
          docId: docVersions.docId,
          kind: docVersions.kind,
          label: docVersions.label,
          createdBy: docVersions.createdBy,
          createdAt: docVersions.createdAt,
        })
        .from(docVersions)
        .where(eq(docVersions.docId, id))
        .orderBy(desc(docVersions.createdAt))
        .limit(100);

      res.status(200).json({ versions });
    }),
  );

  router.get(
    '/:id/versions/:vid',
    validateParams(docVersionParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id, vid } = req.params as z.infer<typeof docVersionParam>;
      await requireDocRole(user.id, id, 'viewer');

      const [version] = await db
        .select()
        .from(docVersions)
        .where(and(eq(docVersions.id, vid), eq(docVersions.docId, id)))
        .limit(1);

      if (!version) {
        throw AppError.notFound('Version not found');
      }

      const previewDoc = new Y.Doc();
      let plainText = '';
      try {
        Y.applyUpdate(previewDoc, version.state);
        plainText = extractPlainTextFromYDoc(previewDoc);
      } finally {
        previewDoc.destroy();
      }

      res.status(200).json({
        version: {
          id: version.id,
          docId: version.docId,
          kind: version.kind,
          label: version.label,
          createdBy: version.createdBy,
          createdAt: version.createdAt,
          stateBase64: Buffer.from(version.state).toString('base64'),
          plainText,
        },
      });
    }),
  );

  router.post(
    '/:id/versions',
    validateParams(docIdParam),
    validateBody(createVersionSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;
      const body = req.body as z.infer<typeof createVersionSchema>;
      await requireDocRole(user.id, id, 'editor');

      const docState = await loadDocState(db, id);
      const ydoc = new Y.Doc();
      let encodedState: Uint8Array;
      try {
        if (docState.snapshot) {
          Y.applyUpdate(ydoc, docState.snapshot);
        }
        for (const u of docState.updates) {
          Y.applyUpdate(ydoc, u);
        }
        encodedState = Y.encodeStateAsUpdate(ydoc);
      } finally {
        ydoc.destroy();
      }

      const [created] = await db
        .insert(docVersions)
        .values({
          docId: id,
          kind: 'manual',
          label: body.label,
          state: encodedState,
          createdBy: user.id,
        })
        .returning({
          id: docVersions.id,
          docId: docVersions.docId,
          kind: docVersions.kind,
          label: docVersions.label,
          createdBy: docVersions.createdBy,
          createdAt: docVersions.createdAt,
        });

      res.status(201).json({ version: created });
    }),
  );

  router.post(
    '/:id/versions/:vid/restore',
    validateParams(docVersionParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id, vid } = req.params as z.infer<typeof docVersionParam>;
      await requireDocRole(user.id, id, 'editor');

      const [version] = await db
        .select()
        .from(docVersions)
        .where(and(eq(docVersions.id, vid), eq(docVersions.docId, id)))
        .limit(1);

      if (!version) {
        throw AppError.notFound('Version not found');
      }

      const stateBase64 = Buffer.from(version.state).toString('base64');

      if (config.GATEWAY_INTERNAL_URL) {
        const gwRes = await fetch(
          `${config.GATEWAY_INTERNAL_URL}/internal/docs/${encodeURIComponent(id)}/restore`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-internal-secret': config.WS_TICKET_SECRET,
            },
            body: JSON.stringify({ stateBase64, userId: user.id }),
          },
        );
        if (!gwRes.ok) {
          throw AppError.internal('Gateway restore failed');
        }
      } else {
        const docState = await loadDocState(db, id);
        const liveDoc = new Y.Doc();
        let forwardUpdate: Uint8Array | null = null;
        try {
          if (docState.snapshot) {
            Y.applyUpdate(liveDoc, docState.snapshot);
          }
          for (const u of docState.updates) {
            Y.applyUpdate(liveDoc, u);
          }
          liveDoc.on('update', (u: Uint8Array) => {
            forwardUpdate = u;
          });
          restoreDocContentFromState(liveDoc, version.state, 'restore');
        } finally {
          liveDoc.destroy();
        }
        if (forwardUpdate) {
          await appendUpdate(db, id, forwardUpdate, user.id);
        }
      }

      await publishControlEvent(pubsub, {
        type: 'doc_restored',
        docId: id,
        versionId: vid,
      });

      res.status(200).json({ ok: true, versionId: vid });
    }),
  );

  // Anchored comments
  router.get(
    '/:id/comments',
    validateParams(docIdParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;
      await requireDocRole(user.id, id, 'viewer');

      const rows = await db
        .select({
          id: comments.id,
          docId: comments.docId,
          parentId: comments.parentId,
          authorId: comments.authorId,
          authorName: users.name,
          authorEmail: users.email,
          body: comments.body,
          anchor: comments.anchor,
          resolvedAt: comments.resolvedAt,
          createdAt: comments.createdAt,
        })
        .from(comments)
        .innerJoin(users, eq(comments.authorId, users.id))
        .where(eq(comments.docId, id))
        .orderBy(asc(comments.createdAt));

      res.status(200).json({ comments: rows });
    }),
  );

  router.post(
    '/:id/comments',
    validateParams(docIdParam),
    validateBody(createCommentSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;
      const body = req.body as z.infer<typeof createCommentSchema>;
      await requireDocRole(user.id, id, 'commenter');

      if (body.parentId) {
        const [parent] = await db
          .select({ id: comments.id })
          .from(comments)
          .where(and(eq(comments.id, body.parentId), eq(comments.docId, id)))
          .limit(1);
        if (!parent) {
          throw AppError.notFound('Parent comment not found');
        }
      }

      const anchorValue = body.anchor
        ? {
            start: body.anchor.start ?? null,
            end: body.anchor.end ?? null,
            ...(body.anchor.quote !== undefined ? { quote: body.anchor.quote } : {}),
          }
        : null;

      const [created] = await db
        .insert(comments)
        .values({
          docId: id,
          parentId: body.parentId ?? null,
          authorId: user.id,
          body: body.body,
          anchor: anchorValue,
        })
        .returning();

      await publishControlEvent(pubsub, {
        type: 'comment_updated',
        docId: id,
      });

      res.status(201).json({
        comment: {
          ...created,
          authorName: user.name,
          authorEmail: user.email,
        },
      });
    }),
  );

  router.post(
    '/:id/comments/:cid/resolve',
    validateParams(docCommentParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id, cid } = req.params as z.infer<typeof docCommentParam>;
      await requireDocRole(user.id, id, 'commenter');

      const [existing] = await db
        .select({ id: comments.id, resolvedAt: comments.resolvedAt })
        .from(comments)
        .where(and(eq(comments.id, cid), eq(comments.docId, id)))
        .limit(1);

      if (!existing) {
        throw AppError.notFound('Comment not found');
      }

      const [updated] = await db
        .update(comments)
        .set({ resolvedAt: existing.resolvedAt ? null : new Date() })
        .where(eq(comments.id, cid))
        .returning();

      await publishControlEvent(pubsub, {
        type: 'comment_updated',
        docId: id,
      });

      res.status(200).json({ comment: updated });
    }),
  );

  return router;
}
