import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { findSimilarChunks, type Database } from '@collabdocs/db';
import { AppError } from '@collabdocs/shared';
import type { ApiConfig } from '../config.js';
import { requestAnswer, requestQueryEmbedding } from '../lib/ai.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { refreshIndex } from '../lib/freshIndex.js';
import { FixedWindowRateLimiter } from '../lib/rateLimit.js';
import { getAuthUser } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const askSchema = z.object({ question: z.string().trim().min(1).max(1000) });

export function createAskRouter(
  db: Database,
  config: ApiConfig,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);
  const limiter = new FixedWindowRateLimiter(5, 60_000);

  router.post(
    '/',
    validateBody(askSchema),
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const { question } = req.body as z.infer<typeof askSchema>;

      const { AI_SERVICE_URL: url, AI_INTERNAL_SECRET: secret } = config;
      if (!url || !secret) {
        throw new AppError('AI features are not configured on this server', {
          statusCode: 503,
          code: 'AI_DISABLED',
        });
      }
      if (!limiter.consume(user.id).allowed) {
        throw AppError.tooManyRequests('Too many AI requests. Try again in a minute.');
      }

      // Bring the index up to date. If that fails, still answer from what is indexed.
      try {
        await refreshIndex(db, { url, secret }, user.id);
      } catch (err) {
        req.log?.warn({ err }, 'Could not refresh the AI index');
      }

      // Retrieve (permission-filtered), then generate.
      const embedding = await requestQueryEmbedding({ url, secret }, question);
      const chunks = await findSimilarChunks(db, user.id, embedding);
      if (chunks.length === 0) {
        res.status(200).json({ answer: 'No indexed documents to search yet.', sources: [] });
        return;
      }

      const { answer, usedSources } = await requestAnswer(
        { url, secret },
        { question, sources: chunks.map(({ title, content }) => ({ title, content })) },
      );

      // Source numbers are 1-based. Ignore any the model made up, and list each doc once.
      const sources = new Map<string, string>();
      for (const n of usedSources) {
        const chunk = chunks[n - 1];
        if (chunk) sources.set(chunk.docId, chunk.title);
      }
      res.status(200).json({
        answer,
        sources: [...sources].map(([docId, title]) => ({ docId, title })),
      });
    }),
  );

  return router;
}
