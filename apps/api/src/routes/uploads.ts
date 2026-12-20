import { randomUUID } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { getEffectiveRole, type Database } from '@collabdocs/db';
import { AppError, hasAtLeastRole } from '@collabdocs/shared';
import { asyncHandler } from '../lib/asyncHandler.js';
import type { ObjectStorage } from '../lib/s3.js';
import { getAuthUser } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
] as const;

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const MIME_TO_EXT: Record<(typeof ALLOWED_IMAGE_MIME_TYPES)[number], string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const presignSchema = z.object({
  docId: z.string().uuid(),
  mime: z.enum(ALLOWED_IMAGE_MIME_TYPES),
  sizeBytes: z.number().int().positive().max(MAX_IMAGE_BYTES),
});

const resolveQuerySchema = z.object({
  docId: z.string().uuid(),
  key: z.string().min(1).max(512),
});

export function createUploadsRouter(
  db: Database,
  storage: ObjectStorage,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.post(
    '/presign',
    validateBody(presignSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const body = req.body as z.infer<typeof presignSchema>;

      const role = await getEffectiveRole(db, user.id, body.docId);
      if (!hasAtLeastRole(role, 'editor')) {
        throw AppError.forbidden('Editor permissions required to upload images');
      }

      const ext = MIME_TO_EXT[body.mime];
      const objectKey = `docs/${body.docId}/${randomUUID()}.${ext}`;
      const uploadUrl = await storage.presignPut(objectKey, body.mime, body.sizeBytes);

      const asset = await db.asset.create({
        data: {
          docId: body.docId,
          uploaderId: user.id,
          objectKey,
          mime: body.mime,
          sizeBytes: body.sizeBytes,
        },
        select: { id: true },
      });

      res.status(201).json({
        assetId: asset.id,
        objectKey,
        uploadUrl,
      });
    }),
  );

  router.get(
    '/resolve',
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const parsed = resolveQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw AppError.badRequest('Invalid resolve query parameters', parsed.error.flatten());
      }

      const { docId, key } = parsed.data;
      const role = await getEffectiveRole(db, user.id, docId);
      if (!hasAtLeastRole(role, 'viewer')) {
        throw AppError.forbidden('Insufficient permissions to view document assets');
      }

      const asset = await db.asset.findFirst({
        where: { docId, objectKey: key },
        select: { id: true },
      });

      if (!asset) {
        throw AppError.notFound('Asset not found');
      }

      const url = await storage.presignGet(key);
      res.status(200).json({ url });
    }),
  );

  return router;
}
