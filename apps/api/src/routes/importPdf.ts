import express, { Router, type RequestHandler } from 'express';
import * as Y from 'yjs';
import { z } from 'zod';
import { saveDocText, type Database } from '@collabdocs/db';
import { AppError, extractPlainTextFromYDoc, hasAtLeastRole, type Role } from '@collabdocs/shared';
import type { ApiConfig } from '../config.js';
import { requestPdfDocumentation } from '../lib/ai.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { FixedWindowRateLimiter } from '../lib/rateLimit.js';
import { blocksToUpdate } from '../lib/richText.js';
import { getAuthUser } from '../middleware/auth.js';

const querySchema = z.object({ workspaceId: z.string().uuid() });

export function createImportRouter(
  db: Database,
  config: ApiConfig,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);
  const limiter = new FixedWindowRateLimiter(3, 60_000);

  router.post(
    '/pdf',
    express.raw({ type: 'application/pdf', limit: '10mb' }),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const query = querySchema.safeParse(req.query);
      if (!query.success) throw AppError.badRequest('A workspace is required');
      const { workspaceId } = query.data;

      // Check permission before spending any AI quota.
      const membership = await db.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: user.id } },
        select: { role: true },
      });
      if (!membership || !hasAtLeastRole(membership.role as Role, 'editor')) {
        throw AppError.forbidden('You must be a workspace editor or owner to create documents');
      }

      const pdf: unknown = req.body;
      if (!Buffer.isBuffer(pdf) || pdf.subarray(0, 5).toString() !== '%PDF-') {
        throw AppError.badRequest('Upload a PDF file');
      }
      const { AI_SERVICE_URL: url, AI_INTERNAL_SECRET: secret } = config;
      if (!url || !secret) {
        throw new AppError('AI features are not configured on this server', {
          statusCode: 503,
          code: 'AI_DISABLED',
        });
      }
      if (!limiter.consume(user.id).allowed) {
        throw AppError.tooManyRequests('Too many imports. Try again in a minute.');
      }

      const result = await requestPdfDocumentation({ url, secret }, pdf);
      const update = blocksToUpdate(result.blocks);
      const ydoc = new Y.Doc();
      Y.applyUpdate(ydoc, update);
      const plainText = extractPlainTextFromYDoc(ydoc);
      ydoc.destroy();

      const id = await db.$transaction(async (tx) => {
        const created = await tx.document.create({
          data: {
            workspaceId,
            title: result.title.trim().slice(0, 200) || 'Imported PDF',
            type: 'doc',
            createdBy: user.id,
          },
          select: { id: true },
        });
        await tx.docUpdate.create({
          data: { docId: created.id, update: Buffer.from(update), originUser: user.id },
        });
        return created.id;
      });
      // Makes the new document searchable straight away.
      await saveDocText(db, id, plainText);
      res.status(201).json({ docId: id });
    }),
  );

  return router;
}
