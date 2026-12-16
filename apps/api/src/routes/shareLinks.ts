import { eq } from 'drizzle-orm';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  docPermissions,
  documents,
  getEffectiveRole,
  shareLinks,
  type Database,
} from '@collabdocs/db';
import { AppError, hasAtLeastRole, publishControlEvent, type PubSub } from '@collabdocs/shared';
import { asyncHandler } from '../lib/asyncHandler.js';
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

      const [link] = await db
        .select({
          id: shareLinks.id,
          docId: shareLinks.docId,
          role: shareLinks.role,
          expiresAt: shareLinks.expiresAt,
          revokedAt: shareLinks.revokedAt,
        })
        .from(shareLinks)
        .where(eq(shareLinks.tokenHash, tokenHash))
        .limit(1);

      if (!link || link.revokedAt !== null) {
        throw AppError.notFound('Share link is invalid or revoked');
      }

      if (link.expiresAt && link.expiresAt.getTime() <= Date.now()) {
        throw AppError.badRequest('Share link has expired');
      }

      const [doc] = await db
        .select({ id: documents.id, deletedAt: documents.deletedAt })
        .from(documents)
        .where(eq(documents.id, link.docId))
        .limit(1);

      if (!doc || doc.deletedAt !== null) {
        throw AppError.notFound('Document not found');
      }

      const existingRole = await getEffectiveRole(db, user.id, link.docId);
      const grantedRole =
        existingRole && hasAtLeastRole(existingRole, link.role) ? existingRole : link.role;

      if (!existingRole || !hasAtLeastRole(existingRole, link.role)) {
        await db
          .insert(docPermissions)
          .values({
            docId: link.docId,
            userId: user.id,
            role: link.role,
          })
          .onConflictDoUpdate({
            target: [docPermissions.docId, docPermissions.userId],
            set: { role: link.role },
          });

        await publishControlEvent(pubsub, {
          type: 'role_changed',
          docId: link.docId,
          userId: user.id,
          role: link.role,
        });
      }

      res.status(200).json({ docId: link.docId, role: grantedRole });
    }),
  );

  return router;
}
