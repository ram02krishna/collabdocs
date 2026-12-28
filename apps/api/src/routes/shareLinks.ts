import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { getEffectiveRole, type Database } from '@collabdocs/db';
import {
  AppError,
  hasAtLeastRole,
  publishControlEvent,
  type PubSub,
  type Role,
} from '@collabdocs/shared';
import { asyncHandler } from '../lib/asyncHandler.js';
import { grantFromLink } from '../lib/linkGrants.js';
import { hashToken } from '../lib/tokens.js';
import { getAuthUser } from '../middleware/auth.js';
import { validateParams } from '../middleware/validate.js';

const tokenParamSchema = z.object({ token: z.string().min(16).max(256) });

export function createShareLinksRouter(
  db: Database,
  pubsub: PubSub,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.post(
    '/:token/redeem',
    validateParams(tokenParamSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { token } = req.params as z.infer<typeof tokenParamSchema>;
      const tokenHash = hashToken(token);

      const link = await db.shareLink.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          docId: true,
          role: true,
          expiresAt: true,
          revokedAt: true,
        },
      });

      if (!link || link.revokedAt !== null) {
        throw AppError.notFound('Share link is invalid or revoked');
      }

      if (link.expiresAt && link.expiresAt.getTime() <= Date.now()) {
        throw AppError.badRequest('Share link has expired');
      }

      const doc = await db.document.findUnique({
        where: { id: link.docId },
        select: { id: true, deletedAt: true },
      });

      if (!doc || doc.deletedAt !== null) {
        throw AppError.notFound('Document not found');
      }

      const linkRole = link.role as Role;
      const existingRole = await getEffectiveRole(db, user.id, link.docId);
      const grantedRole =
        existingRole && hasAtLeastRole(existingRole, linkRole) ? existingRole : linkRole;

      if (!existingRole || !hasAtLeastRole(existingRole, linkRole)) {
        const existing = await db.docPermission.findUnique({
          where: { docId_userId: { docId: link.docId, userId: user.id } },
          select: { role: true, shareLinkId: true, roleBeforeLink: true },
        });
        const grant = grantFromLink(existing, { id: link.id, role: linkRole });

        await db.docPermission.upsert({
          where: { docId_userId: { docId: link.docId, userId: user.id } },
          create: {
            docId: link.docId,
            userId: user.id,
            ...grant,
          },
          update: grant,
        });

        await publishControlEvent(pubsub, {
          type: 'role_changed',
          docId: link.docId,
          userId: user.id,
          role: linkRole,
        });
      }

      res.status(200).json({ docId: link.docId, role: grantedRole });
    }),
  );

  return router;
}
