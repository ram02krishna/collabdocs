import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Database } from '@collabdocs/db';
import { AppError, publishControlEvent, roleSchema, type PubSub } from '@collabdocs/shared';
import { asyncHandler } from '../lib/asyncHandler.js';
import { getAuthUser } from '../middleware/auth.js';
import { validateBody, validateParams } from '../middleware/validate.js';

const workspaceIdParam = z.object({ id: z.string().uuid() });
const memberParam = z.object({ id: z.string().uuid(), userId: z.string().uuid() });
const createWorkspaceSchema = z.object({ name: z.string().trim().min(1).max(100) });
const inviteMemberSchema = z.object({
  email: z.string().trim().email(),
  role: roleSchema,
});
const updateMemberRoleSchema = z.object({ role: roleSchema });

export function createWorkspacesRouter(
  db: Database,
  requireAuth: RequestHandler,
  pubsub?: PubSub,
): Router {
  const router = Router();
  router.use(requireAuth);

  /**
   * Live editing sessions cache the role resolved at connect time. After a workspace
   * membership change, ask every gateway to re-resolve that user's role on each doc of the
   * workspace so removed/demoted members lose access immediately instead of at reconnect.
   */
  async function notifyMembershipChange(workspaceId: string, userId: string): Promise<void> {
    if (!pubsub) return;
    const docs = await db.document.findMany({
      where: { workspaceId, deletedAt: null },
      select: { id: true },
      take: 1000,
    });
    await Promise.allSettled(
      docs.map((d) => publishControlEvent(pubsub, { type: 'access_revoked', docId: d.id, userId })),
    );
  }

  async function assertNotLastOwner(workspaceId: string, message: string): Promise<void> {
    const ownerCount = await db.workspaceMember.count({
      where: { workspaceId, role: 'owner' },
    });
    if (ownerCount <= 1) {
      throw AppError.badRequest(message);
    }
  }

  async function requireWorkspaceOwner(workspaceId: string, userId: string): Promise<void> {
    const member = await db.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { role: true },
    });

    if (!member) {
      throw AppError.forbidden('You are not a member of this workspace');
    }
    if (member.role !== 'owner') {
      throw AppError.forbidden('Only workspace owners can manage members');
    }
  }

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const memberships = await db.workspaceMember.findMany({
        where: { userId: user.id },
        include: { workspace: true },
        orderBy: { workspace: { createdAt: 'asc' } },
      });

      const rows = memberships.map((m) => ({
        id: m.workspace.id,
        name: m.workspace.name,
        ownerId: m.workspace.ownerId,
        createdAt: m.workspace.createdAt,
        role: m.role,
      }));

      res.status(200).json({ workspaces: rows });
    }),
  );

  router.post(
    '/',
    validateBody(createWorkspaceSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const body = req.body as z.infer<typeof createWorkspaceSchema>;

      const created = await db.$transaction(async (tx) => {
        const ws = await tx.workspace.create({
          data: { name: body.name, ownerId: user.id },
        });
        await tx.workspaceMember.create({
          data: {
            workspaceId: ws.id,
            userId: user.id,
            role: 'owner',
          },
        });
        return { ...ws, role: 'owner' as const };
      });

      res.status(201).json({ workspace: created });
    }),
  );

  router.patch(
    '/:id',
    validateParams(workspaceIdParam),
    validateBody(createWorkspaceSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof workspaceIdParam>;
      const body = req.body as z.infer<typeof createWorkspaceSchema>;

      await requireWorkspaceOwner(id, user.id);

      const updated = await db.workspace.update({
        where: { id },
        data: { name: body.name },
      });

      res.status(200).json({ workspace: { ...updated, role: 'owner' as const } });
    }),
  );

  router.get(
    '/:id/members',
    validateParams(workspaceIdParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof workspaceIdParam>;

      const membership = await db.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: id, userId: user.id } },
        select: { role: true },
      });

      if (!membership) {
        throw AppError.forbidden('You are not a member of this workspace');
      }

      const rows = await db.workspaceMember.findMany({
        where: { workspaceId: id },
        include: {
          user: {
            select: { id: true, email: true, name: true },
          },
        },
        orderBy: { user: { email: 'asc' } },
      });

      const members = rows.map((row) => ({
        userId: row.user.id,
        email: row.user.email,
        name: row.user.name,
        role: row.role,
      }));

      res.status(200).json({ members });
    }),
  );

  router.post(
    '/:id/members',
    validateParams(workspaceIdParam),
    validateBody(inviteMemberSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof workspaceIdParam>;
      const body = req.body as z.infer<typeof inviteMemberSchema>;

      await requireWorkspaceOwner(id, user.id);

      const targetUser = await db.user.findUnique({
        where: { email: body.email.toLowerCase() },
        select: { id: true, email: true, name: true },
      });

      if (!targetUser) {
        throw AppError.notFound('User with that email not found');
      }

      const current = await db.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: id, userId: targetUser.id } },
        select: { role: true },
      });
      if (current?.role === 'owner' && body.role !== 'owner') {
        await assertNotLastOwner(id, 'Cannot demote the last workspace owner');
      }

      await db.workspaceMember.upsert({
        where: { workspaceId_userId: { workspaceId: id, userId: targetUser.id } },
        create: { workspaceId: id, userId: targetUser.id, role: body.role },
        update: { role: body.role },
      });

      if (current && current.role !== body.role) {
        await notifyMembershipChange(id, targetUser.id);
      }

      res.status(201).json({
        member: {
          userId: targetUser.id,
          email: targetUser.email,
          name: targetUser.name,
          role: body.role,
        },
      });
    }),
  );

  router.patch(
    '/:id/members/:userId',
    validateParams(memberParam),
    validateBody(updateMemberRoleSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id, userId } = req.params as z.infer<typeof memberParam>;
      const body = req.body as z.infer<typeof updateMemberRoleSchema>;

      await requireWorkspaceOwner(id, user.id);

      const existing = await db.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: id, userId } },
        select: { role: true },
      });

      if (!existing) {
        throw AppError.notFound('Workspace member not found');
      }

      if (existing.role === 'owner' && body.role !== 'owner') {
        await assertNotLastOwner(id, 'Cannot demote the last workspace owner');
      }

      await db.workspaceMember.update({
        where: { workspaceId_userId: { workspaceId: id, userId } },
        data: { role: body.role },
      });

      await notifyMembershipChange(id, userId);
      res.status(200).json({ userId, role: body.role });
    }),
  );

  router.delete(
    '/:id/members/:userId',
    validateParams(memberParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id, userId } = req.params as z.infer<typeof memberParam>;

      if (user.id !== userId) {
        await requireWorkspaceOwner(id, user.id);
      }

      const existing = await db.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: id, userId } },
        select: { role: true },
      });

      if (!existing) {
        throw AppError.notFound('Workspace member not found');
      }

      if (existing.role === 'owner') {
        await assertNotLastOwner(id, 'Cannot remove the last workspace owner');
      }

      // Also drop direct grants and redeemed share links, or the person would keep access.
      await db.$transaction([
        db.docPermission.deleteMany({ where: { userId, document: { workspaceId: id } } }),
        db.workspaceMember.delete({
          where: { workspaceId_userId: { workspaceId: id, userId } },
        }),
      ]);

      await notifyMembershipChange(id, userId);
      res.status(204).send();
    }),
  );

  router.delete(
    '/:id',
    validateParams(workspaceIdParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof workspaceIdParam>;

      await requireWorkspaceOwner(id, user.id);

      const docs = pubsub
        ? await db.document.findMany({
            where: { workspaceId: id, deletedAt: null },
            select: { id: true },
          })
        : [];

      await db.workspace.delete({
        where: { id },
      });

      if (pubsub && docs.length > 0) {
        await Promise.allSettled(
          docs.map((d) => publishControlEvent(pubsub, { type: 'doc_deleted', docId: d.id })),
        );
      }

      res.status(204).send();
    }),
  );

  return router;
}
