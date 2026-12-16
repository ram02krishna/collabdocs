import { and, asc, eq } from 'drizzle-orm';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { users, workspaceMembers, workspaces, type Database } from '@collabdocs/db';
import { AppError, roleSchema } from '@collabdocs/shared';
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

export function createWorkspacesRouter(db: Database, requireAuth: RequestHandler): Router {
  const router = Router();
  router.use(requireAuth);

  async function requireWorkspaceOwner(workspaceId: string, userId: string): Promise<void> {
    const [member] = await db
      .select({ role: workspaceMembers.role })
      .from(workspaceMembers)
      .where(
        and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)),
      )
      .limit(1);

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
      const rows = await db
        .select({
          id: workspaces.id,
          name: workspaces.name,
          ownerId: workspaces.ownerId,
          createdAt: workspaces.createdAt,
          role: workspaceMembers.role,
        })
        .from(workspaceMembers)
        .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
        .where(eq(workspaceMembers.userId, user.id))
        .orderBy(asc(workspaces.createdAt));

      res.status(200).json({ workspaces: rows });
    }),
  );

  router.post(
    '/',
    validateBody(createWorkspaceSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const body = req.body as z.infer<typeof createWorkspaceSchema>;

      const created = await db.transaction(async (tx) => {
        const [ws] = await tx
          .insert(workspaces)
          .values({ name: body.name, ownerId: user.id })
          .returning();
        if (!ws) {
          throw AppError.internal('Failed to create workspace');
        }
        await tx.insert(workspaceMembers).values({
          workspaceId: ws.id,
          userId: user.id,
          role: 'owner',
        });
        return { ...ws, role: 'owner' as const };
      });

      res.status(201).json({ workspace: created });
    }),
  );

  router.get(
    '/:id/members',
    validateParams(workspaceIdParam),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { id } = req.params as z.infer<typeof workspaceIdParam>;

      const [membership] = await db
        .select({ role: workspaceMembers.role })
        .from(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, id), eq(workspaceMembers.userId, user.id)))
        .limit(1);

      if (!membership) {
        throw AppError.forbidden('You are not a member of this workspace');
      }

      const members = await db
        .select({
          userId: users.id,
          email: users.email,
          name: users.name,
          role: workspaceMembers.role,
        })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .where(eq(workspaceMembers.workspaceId, id))
        .orderBy(asc(users.email));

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

      const [targetUser] = await db
        .select({ id: users.id, email: users.email, name: users.name })
        .from(users)
        .where(eq(users.email, body.email))
        .limit(1);

      if (!targetUser) {
        throw AppError.notFound('User with that email not found');
      }

      await db
        .insert(workspaceMembers)
        .values({ workspaceId: id, userId: targetUser.id, role: body.role })
        .onConflictDoUpdate({
          target: [workspaceMembers.workspaceId, workspaceMembers.userId],
          set: { role: body.role },
        });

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

      const [existing] = await db
        .select({ role: workspaceMembers.role })
        .from(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, id), eq(workspaceMembers.userId, userId)))
        .limit(1);

      if (!existing) {
        throw AppError.notFound('Workspace member not found');
      }

      if (existing.role === 'owner' && body.role !== 'owner') {
        const owners = await db
          .select({ userId: workspaceMembers.userId })
          .from(workspaceMembers)
          .where(and(eq(workspaceMembers.workspaceId, id), eq(workspaceMembers.role, 'owner')));
        if (owners.length <= 1) {
          throw AppError.badRequest('Cannot demote the last workspace owner');
        }
      }

      await db
        .update(workspaceMembers)
        .set({ role: body.role })
        .where(and(eq(workspaceMembers.workspaceId, id), eq(workspaceMembers.userId, userId)));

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

      const [existing] = await db
        .select({ role: workspaceMembers.role })
        .from(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, id), eq(workspaceMembers.userId, userId)))
        .limit(1);

      if (!existing) {
        throw AppError.notFound('Workspace member not found');
      }

      if (existing.role === 'owner') {
        const owners = await db
          .select({ userId: workspaceMembers.userId })
          .from(workspaceMembers)
          .where(and(eq(workspaceMembers.workspaceId, id), eq(workspaceMembers.role, 'owner')));
        if (owners.length <= 1) {
          throw AppError.badRequest('Cannot remove the last workspace owner');
        }
      }

      await db
        .delete(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, id), eq(workspaceMembers.userId, userId)));

      res.status(204).send();
    }),
  );

  return router;
}
