import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { Database } from '@collabdocs/db';
import { asyncHandler } from '../lib/asyncHandler.js';
import { getAuthUser } from '../middleware/auth.js';

const searchQuerySchema = z.object({
  q: z.string().max(200).optional(),
});

interface SearchRow {
  id: string;
  workspaceId: string;
  title: string;
  type: string;
  updatedAt: Date;
  rank: number;
  snippet: string;
}

function escapeLikePattern(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

export function createSearchRouter(db: Database, requireAuth: RequestHandler): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const user = getAuthUser(req);
      const parsed = searchQuerySchema.safeParse(req.query);
      const rawQuery = parsed.success ? (parsed.data.q ?? '') : '';
      const trimmed = rawQuery.trim();

      if (!trimmed) {
        res.status(200).json({ results: [] });
        return;
      }

      const likePattern = `%${escapeLikePattern(trimmed)}%`;

      const rows = await db.$queryRaw<SearchRow[]>`
        SELECT
          d.id,
          d.workspace_id AS "workspaceId",
          d.title,
          d.type,
          d.updated_at AS "updatedAt",
          ts_rank(
            coalesce(d.search, to_tsvector('english', coalesce(d.title, '') || ' ' || coalesce(d.plain_text, ''))),
            websearch_to_tsquery('english', ${trimmed})
          )::float AS rank,
          CASE
            WHEN length(coalesce(d.plain_text, '')) > 0
            THEN ts_headline(
              'english',
              d.plain_text,
              websearch_to_tsquery('english', ${trimmed}),
              'MaxWords=24, MinWords=6, ShortWord=2, StartSel=[[, StopSel=]]'
            )
            ELSE ''
          END AS snippet
        FROM documents d
        WHERE d.deleted_at IS NULL
          AND (
            EXISTS (
              SELECT 1 FROM doc_permissions dp
              WHERE dp.doc_id = d.id AND dp.user_id = ${user.id}::uuid
            )
            OR EXISTS (
              SELECT 1 FROM workspace_members wm
              WHERE wm.workspace_id = d.workspace_id AND wm.user_id = ${user.id}::uuid
            )
          )
          AND (
            coalesce(d.search, to_tsvector('english', coalesce(d.title, '') || ' ' || coalesce(d.plain_text, ''))) @@ websearch_to_tsquery('english', ${trimmed})
            OR d.title ILIKE ${likePattern} ESCAPE '\'
          )
        ORDER BY rank DESC, d.updated_at DESC
        LIMIT 20
      `;

      res.status(200).json({ results: rows });
    }),
  );

  return router;
}
