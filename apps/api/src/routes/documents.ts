import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { Router, type RequestHandler } from 'express';
import * as Y from 'yjs';
import { z } from 'zod';
import {
  Prisma,
  appendUpdate,
  getEffectiveRole,
  loadDocState,
  type Database,
} from '@collabdocs/db';
import {
  AppError,
  docTypeSchema,
  extractPlainTextFromYDoc,
  hasAtLeastRole,
  resolveDocRole,
  publishControlEvent,
  readCanvasShapes,
  restoreDocContentFromState,
  roleSchema,
  type PubSub,
  type Role,
} from '@collabdocs/shared';
import type { ApiConfig } from '../config.js';
import {
  MAX_SUMMARY_CHARS,
  requestDiagram,
  requestRewrite,
  requestSummary,
} from '../lib/ai.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { MANUAL_GRANT } from '../lib/linkGrants.js';
import { FixedWindowRateLimiter } from '../lib/rateLimit.js';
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
  // Anyone holding a link can redeem it, so links may never grant ownership.
  role: roleSchema.exclude(['owner']).default('viewer'),
  expiresInHours: z
    .number()
    .int()
    .positive()
    .max(24 * 365)
    .optional(),
});

const docSelect = {
  id: true,
  workspaceId: true,
  parentId: true,
  title: true,
  type: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.DocumentSelect;

export interface DocumentsRouterDeps {
  db: Database;
  config: ApiConfig;
  pubsub: PubSub;
  requireAuth: RequestHandler;
}

const rewriteSchema = z.object({
  text: z.string().min(1).max(5000),
  action: z.enum(['improve', 'shorten', 'expand', 'grammar', 'translate', 'actions']),
  language: z.enum(['English', 'Hindi', 'Spanish', 'French', 'German']).optional(),
});
const diagramRequestSchema = z.object({ prompt: z.string().trim().min(1).max(1000) });

export function createDocumentsRouter(deps: DocumentsRouterDeps): Router {
  const { db, config, pubsub, requireAuth } = deps;
  const router = Router();
  router.use(requireAuth);
  const aiRateLimiter = new FixedWindowRateLimiter(10, 60_000);

  /** The AI service settings, after checking it is configured and the user is within limits. */
  const useAi = (userId: string) => {
    const { AI_SERVICE_URL: url, AI_INTERNAL_SECRET: secret } = config;
    if (!url || !secret) {
      throw new AppError('AI features are not configured on this server', {
        statusCode: 503,
        code: 'AI_DISABLED',
      });
    }
    if (!aiRateLimiter.consume(userId).allowed) {
      throw AppError.tooManyRequests('Too many AI requests. Try again in a minute.');
    }
    return { url, secret };
  };

  async function requireDocRole(
    userId: string,
    docId: string,
    requiredRole: Role,
  ): Promise<{ role: Role; workspaceId: string }> {
    const doc = await db.document.findUnique({
      where: { id: docId },
      select: {
        id: true,
        workspaceId: true,
        deletedAt: true,
      },
    });

    if (!doc || doc.deletedAt !== null) {
      throw AppError.notFound('Document not found');
    }

    const role = await getEffectiveRole(db, userId, docId);
    if (!hasAtLeastRole(role, requiredRole) || !role) {
      throw AppError.forbidden('Insufficient document permissions');
    }

    return { role, workspaceId: doc.workspaceId };
  }

  /** A parent must live in the same workspace, be undeleted, and must not create a cycle. */
  async function assertValidParent(
    docId: string,
    workspaceId: string,
    parentId: string,
  ): Promise<void> {
    if (parentId === docId) {
      throw AppError.badRequest('A document cannot be its own parent');
    }

    let cursor: string | null = parentId;
    for (let depth = 0; cursor && depth < 100; depth += 1) {
      const node: {
        id: string;
        workspaceId: string;
        parentId: string | null;
        deletedAt: Date | null;
      } | null = await db.document.findUnique({
        where: { id: cursor },
        select: {
          id: true,
          workspaceId: true,
          parentId: true,
          deletedAt: true,
        },
      });

      if (!node || node.deletedAt !== null || node.workspaceId !== workspaceId) {
        throw AppError.badRequest('Parent document not found in this workspace');
      }
      if (node.parentId === docId) {
        throw AppError.badRequest('Moving the document there would create a cycle');
      }
      cursor = node.parentId;
    }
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

      const [memberWorkspaces, explicitPerms] = await Promise.all([
        db.workspaceMember.findMany({
          where: { userId: user.id },
          select: { workspaceId: true, role: true },
        }),
        db.docPermission.findMany({
          where: { userId: user.id },
          select: { docId: true, role: true },
        }),
      ]);

      const wsRoleMap = new Map<string, Role>();
      for (const m of memberWorkspaces) {
        wsRoleMap.set(m.workspaceId, m.role as Role);
      }

      const docRoleMap = new Map<string, Role>();
      for (const p of explicitPerms) {
        docRoleMap.set(p.docId, p.role as Role);
      }

      const scope = typeof req.query.scope === 'string' ? req.query.scope : undefined;
      const sharedOnly = scope === 'shared';
      const trashOnly = scope === 'trash';

      if (workspaceIdQuery && !wsRoleMap.has(workspaceIdQuery.data)) {
        throw AppError.forbidden('You are not a member of this workspace');
      }

      if (trashOnly) {
        const ownerWorkspaceIds = Array.from(wsRoleMap.entries())
          .filter(([, r]) => r === 'owner')
          .map(([wsId]) => wsId)
          .filter((wsId) => !workspaceIdQuery || wsId === workspaceIdQuery.data);
        const ownerDocIds = Array.from(docRoleMap.entries())
          .filter(([, r]) => r === 'owner')
          .map(([dId]) => dId);

        const trashed =
          ownerWorkspaceIds.length > 0 || ownerDocIds.length > 0
            ? await db.document.findMany({
                where: {
                  deletedAt: { not: null },
                  OR: [
                    ...(ownerWorkspaceIds.length > 0
                      ? [{ workspaceId: { in: ownerWorkspaceIds } }]
                      : []),
                    ...(ownerDocIds.length > 0 ? [{ id: { in: ownerDocIds } }] : []),
                  ],
                },
                select: { ...docSelect, deletedAt: true },
                orderBy: { deletedAt: 'desc' },
              })
            : [];

        const results = trashed.map((doc) => ({
          ...doc,
          role: resolveDocRole(docRoleMap.get(doc.id), wsRoleMap.get(doc.workspaceId)) ?? 'owner',
        }));
        res.status(200).json({ documents: results });
        return;
      }

      const targetWorkspaceIds = sharedOnly
        ? []
        : workspaceIdQuery
          ? [workspaceIdQuery.data]
          : Array.from(wsRoleMap.keys());

      const wsDocs =
        targetWorkspaceIds.length > 0
          ? await db.document.findMany({
              where: {
                workspaceId: { in: targetWorkspaceIds },
                deletedAt: null,
              },
              select: docSelect,
              orderBy: { updatedAt: 'desc' },
            })
          : [];

      // "Shared with me": explicit permissions on docs in workspaces the user does not belong to.
      // Without a workspace filter, explicit grants inside member workspaces are already covered above.
      const wantsShared = sharedOnly || !workspaceIdQuery;
      const listedIds = new Set(wsDocs.map((d) => d.id));
      const sharedCandidateIds = wantsShared
        ? Array.from(docRoleMap.keys()).filter((id) => !listedIds.has(id))
        : [];

      const sharedDocs =
        sharedCandidateIds.length > 0
          ? (
              await db.document.findMany({
                where: {
                  id: { in: sharedCandidateIds },
                  deletedAt: null,
                },
                select: docSelect,
                orderBy: { updatedAt: 'desc' },
              })
            ).filter((d) => !sharedOnly || !wsRoleMap.has(d.workspaceId))
          : [];

      const combined = [...wsDocs, ...sharedDocs].map((doc) => ({
        ...doc,
        role: resolveDocRole(docRoleMap.get(doc.id), wsRoleMap.get(doc.workspaceId)) ?? 'viewer',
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

      const membership = await db.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: body.workspaceId, userId: user.id } },
        select: { role: true },
      });

      if (!membership || !hasAtLeastRole(membership.role as Role, 'editor')) {
        throw AppError.forbidden('You must be a workspace editor or owner to create documents');
      }

      if (body.parentId) {
        const parent = await db.document.findFirst({
          where: {
            id: body.parentId,
            workspaceId: body.workspaceId,
            deletedAt: null,
          },
          select: { id: true },
        });
        if (!parent) {
          throw AppError.badRequest('Parent document not found in this workspace');
        }
      }

      const doc = await db.$transaction(async (tx) => {
        const created = await tx.document.create({
          data: {
            workspaceId: body.workspaceId,
            parentId: body.parentId ?? null,
            title: body.title,
            type: body.type,
            createdBy: user.id,
          },
          select: docSelect,
        });
        await tx.$executeRaw`
          UPDATE documents
          SET search = to_tsvector('english', ${body.title})
          WHERE id = ${created.id}::uuid
        `;
        return created;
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

      const doc = await db.document.findUnique({
        where: { id },
        select: docSelect,
      });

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

      const { workspaceId } = await requireDocRole(user.id, id, 'editor');
      if (body.parentId) {
        await assertValidParent(id, workspaceId, body.parentId);
      }

      const updated = await db.$transaction(async (tx) => {
        const doc = await tx.document.update({
          where: { id },
          data: {
            ...(body.title !== undefined ? { title: body.title } : {}),
            ...(body.parentId !== undefined ? { parentId: body.parentId } : {}),
            updatedAt: new Date(),
          },
          select: docSelect,
        });

        if (body.title !== undefined) {
          await tx.$executeRaw`
            UPDATE documents
            SET search = to_tsvector('english', ${body.title} || ' ' || coalesce(plain_text, ''))
            WHERE id = ${id}::uuid
          `;
        }

        return doc;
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
      const permanent = req.query.permanent === 'true';

      if (permanent) {
        const doc = await db.document.findUnique({
          where: { id },
          select: { id: true, workspaceId: true },
        });
        if (!doc) {
          throw AppError.notFound('Document not found');
        }
        const docPerm = await db.docPermission.findUnique({
          where: { docId_userId: { docId: id, userId: user.id } },
          select: { role: true },
        });
        const wsPerm = await db.workspaceMember.findUnique({
          where: { workspaceId_userId: { workspaceId: doc.workspaceId, userId: user.id } },
          select: { role: true },
        });
        const effective = resolveDocRole(
          docPerm?.role as Role | undefined,
          wsPerm?.role as Role | undefined,
        );
        if (!hasAtLeastRole(effective, 'owner')) {
          throw AppError.forbidden('Only document owners can permanently delete documents');
        }
        await db.document.delete({ where: { id } });
        await publishControlEvent(pubsub, { type: 'doc_deleted', docId: id });
        res.status(204).send();
        return;
      }

      await requireDocRole(user.id, id, 'owner');

      await db.document.update({
        where: { id },
        data: { deletedAt: new Date(), updatedAt: new Date() },
      });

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

      const doc = await db.document.findUnique({
        where: { id },
        select: {
          id: true,
          workspaceId: true,
          deletedAt: true,
        },
      });

      if (!doc) {
        throw AppError.notFound('Document not found');
      }

      const docPerm = await db.docPermission.findUnique({
        where: { docId_userId: { docId: id, userId: user.id } },
        select: { role: true },
      });

      const wsPerm = await db.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: doc.workspaceId, userId: user.id } },
        select: { role: true },
      });

      const effective = resolveDocRole(
          docPerm?.role as Role | undefined,
          wsPerm?.role as Role | undefined,
        );
      if (!hasAtLeastRole(effective, 'owner')) {
        throw AppError.forbidden('Only document owners can restore deleted documents');
      }

      const restored = await db.document.update({
        where: { id },
        data: { deletedAt: null, updatedAt: new Date() },
        select: docSelect,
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

      const rows = await db.docPermission.findMany({
        where: { docId: id },
        include: {
          user: { select: { id: true, email: true, name: true } },
        },
      });

      const permissions = rows.map((row) => ({
        userId: row.user.id,
        email: row.user.email,
        name: row.user.name,
        role: row.role,
      }));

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

      const targetUser = await db.user.findUnique({
        where: body.userId ? { id: body.userId } : { email: body.email!.toLowerCase() },
        select: { id: true, email: true, name: true },
      });

      if (!targetUser) {
        throw AppError.notFound('Target user not found');
      }
      if (targetUser.id === user.id) {
        // An explicit grant overrides workspace roles, so changing your own would risk locking
        // yourself out of the document.
        throw AppError.badRequest('You cannot change your own access to this document');
      }

      await db.docPermission.upsert({
        where: { docId_userId: { docId: id, userId: targetUser.id } },
        create: { docId: id, userId: targetUser.id, role: body.role },
        update: { role: body.role, ...MANUAL_GRANT },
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
      if (userId === user.id) {
        throw AppError.badRequest('You cannot change your own access to this document');
      }

      const target = await db.user.findUnique({
        where: { id: userId },
        select: { id: true },
      });
      if (!target) {
        throw AppError.notFound('Target user not found');
      }

      await db.docPermission.upsert({
        where: { docId_userId: { docId: id, userId } },
        create: { docId: id, userId, role: body.role },
        update: { role: body.role, ...MANUAL_GRANT },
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
      if (userId === user.id) {
        throw AppError.badRequest('You cannot remove your own access to this document');
      }

      await db.docPermission.deleteMany({
        where: { docId: id, userId },
      });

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

      const links = await db.shareLink.findMany({
        where: { docId: id, revokedAt: null },
        select: {
          id: true,
          docId: true,
          role: true,
          expiresAt: true,
          revokedAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      });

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

      const link = await db.shareLink.create({
        data: {
          docId: id,
          tokenHash: hashToken(rawToken),
          role: body.role,
          expiresAt,
        },
        select: {
          id: true,
          docId: true,
          role: true,
          expiresAt: true,
          revokedAt: true,
          createdAt: true,
        },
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

      const updated = await db.shareLink.updateMany({
        where: { id: linkId, docId: id },
        data: { revokedAt: new Date() },
      });

      if (updated.count === 0) {
        throw AppError.notFound('Share link not found');
      }

      // Optionally undo what the link granted to the people who joined through it.
      if (req.query.removeMembers === 'true') {
        const where = { docId: id, shareLinkId: linkId };
        const grants = await db.docPermission.findMany({
          where,
          select: { userId: true, roleBeforeLink: true },
        });
        await db.$transaction([
          ...grants.flatMap(({ userId, roleBeforeLink }) =>
            roleBeforeLink
              ? [
                  db.docPermission.update({
                    where: { docId_userId: { docId: id, userId } },
                    data: { role: roleBeforeLink, ...MANUAL_GRANT },
                  }),
                ]
              : [],
          ),
          db.docPermission.deleteMany({ where }),
        ]);
        // The gateway re-reads each person's role, so open sessions change at once.
        for (const { userId } of grants) {
          await publishControlEvent(pubsub, { type: 'access_revoked', docId: id, userId });
        }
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

      const versions = await db.docVersion.findMany({
        where: { docId: id },
        select: {
          id: true,
          docId: true,
          kind: true,
          label: true,
          createdBy: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });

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

      const version = await db.docVersion.findFirst({
        where: { id: vid, docId: id },
      });

      if (!version) {
        throw AppError.notFound('Version not found');
      }

      const previewDoc = new Y.Doc();
      let plainText = '';
      let shapeCount = 0;
      try {
        Y.applyUpdate(previewDoc, version.state);
        plainText = extractPlainTextFromYDoc(previewDoc);
        shapeCount = readCanvasShapes(previewDoc).size;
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
          shapeCount,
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

      const created = await db.docVersion.create({
        data: {
          docId: id,
          kind: 'manual',
          label: body.label,
          state: Buffer.from(encodedState),
          createdBy: user.id,
        },
        select: {
          id: true,
          docId: true,
          kind: true,
          label: true,
          createdBy: true,
          createdAt: true,
        },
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

      const version = await db.docVersion.findFirst({
        where: { id: vid, docId: id },
      });

      if (!version) {
        throw AppError.notFound('Version not found');
      }

      const stateBase64 = Buffer.from(version.state).toString('base64');

      if (config.GATEWAY_INTERNAL_URL) {
        const gwRes = await fetch(
          `${config.GATEWAY_INTERNAL_URL.replace(/\/+$/, '')}/internal/docs/${encodeURIComponent(id)}/restore`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-internal-secret': config.WS_TICKET_SECRET,
            },
            body: JSON.stringify({ stateBase64, userId: user.id }),
            signal: AbortSignal.timeout(30_000),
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

  router.post(
    '/:id/summarize',
    validateParams(docIdParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;
      await requireDocRole(user.id, id, 'viewer');

      const ai = useAi(user.id);

      const doc = await db.document.findUnique({ where: { id }, select: { title: true } });
      // Read the live CRDT state: documents.plain_text lags until the worker compacts.
      const state = await loadDocState(db, id);
      const ydoc = new Y.Doc();
      let text: string;
      try {
        if (state.snapshot) Y.applyUpdate(ydoc, state.snapshot);
        for (const update of state.updates) Y.applyUpdate(ydoc, update);
        text = extractPlainTextFromYDoc(ydoc).trim();
      } finally {
        ydoc.destroy();
      }
      if (!text) {
        throw AppError.badRequest('There is no text to summarize yet');
      }

      const result = await requestSummary(
        ai,
        { title: doc?.title ?? '', text: text.slice(0, MAX_SUMMARY_CHARS) },
      );
      res.status(200).json({ ...result, truncated: text.length > MAX_SUMMARY_CHARS });
    }),
  );

  router.post(
    '/:id/rewrite',
    validateParams(docIdParam),
    validateBody(rewriteSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;
      await requireDocRole(user.id, id, 'editor');
      const ai = useAi(user.id);

      // Stop the model if the user closes the dialog.
      const abort = new AbortController();
      res.on('close', () => {
        if (!res.writableEnded) abort.abort();
      });
      const body = await requestRewrite(ai, req.body, abort.signal);
      res.status(200).set({
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
      });
      // A failure midway cuts the connection, which the browser reports as an error.
      await pipeline(Readable.fromWeb(body as NodeReadableStream), res).catch(() => res.destroy());
    }),
  );

  router.post(
    '/:id/diagram',
    validateParams(docIdParam),
    validateBody(diagramRequestSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof docIdParam>;
      await requireDocRole(user.id, id, 'editor');
      const { prompt } = req.body as z.infer<typeof diagramRequestSchema>;
      res.status(200).json(await requestDiagram(useAi(user.id), prompt));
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

      const commentRows = await db.comment.findMany({
        where: { docId: id },
        include: {
          author: {
            select: { name: true, email: true },
          },
        },
        orderBy: { createdAt: 'asc' },
      });

      const rows = commentRows.map((c) => ({
        id: c.id,
        docId: c.docId,
        parentId: c.parentId,
        authorId: c.authorId,
        authorName: c.author.name,
        authorEmail: c.author.email,
        body: c.body,
        anchor: c.anchor,
        resolvedAt: c.resolvedAt,
        createdAt: c.createdAt,
      }));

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
        const parent = await db.comment.findFirst({
          where: { id: body.parentId, docId: id },
          select: { id: true },
        });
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

      const created = await db.comment.create({
        data: {
          docId: id,
          parentId: body.parentId ?? null,
          authorId: user.id,
          body: body.body,
          anchor: anchorValue ? (anchorValue as Prisma.InputJsonValue) : Prisma.JsonNull,
        },
      });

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

      const existing = await db.comment.findFirst({
        where: { id: cid, docId: id },
        select: { id: true, resolvedAt: true },
      });

      if (!existing) {
        throw AppError.notFound('Comment not found');
      }

      const updated = await db.comment.update({
        where: { id: cid },
        data: { resolvedAt: existing.resolvedAt ? null : new Date() },
      });

      await publishControlEvent(pubsub, {
        type: 'comment_updated',
        docId: id,
      });

      res.status(200).json({ comment: updated });
    }),
  );

  return router;
}
