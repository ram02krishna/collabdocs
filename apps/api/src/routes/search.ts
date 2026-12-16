import { and, desc, isNull, sql } from 'drizzle-orm';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { documents, type Database } from '@collabdocs/db';
import { asyncHandler } from '../lib/asyncHandler.js';
import { getAuthUser } from '../middleware/auth.js';

const searchQuerySchema = z.object({
  q: z.string().max(200).optional(),
});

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

      const tsQuery = sql`websearch_to_tsquery('english', ${trimmed})`;
      const searchVector = sql`coalesce(${documents.search}, to_tsvector('english', coalesce(${documents.title}, '') || ' ' || coalesce(${documents.plainText}, '')))`;
      const likePattern = `%${escapeLikePattern(trimmed)}%`;

      const rows = await db
        .select({
          id: documents.id,
          workspaceId: documents.workspaceId,
          title: documents.title,
          type: documents.type,
          updatedAt: documents.updatedAt,
          rank: sql<number>`ts_rank(${searchVector}, ${tsQuery})::float`,
          snippet: sql<string>`CASE
            WHEN length(coalesce(${documents.plainText}, '')) > 0
            THEN ts_headline(
              'english',
              ${documents.plainText},
              ${tsQuery},
              'MaxWords=24, MinWords=6, ShortWord=2, StartSel=[[, StopSel=]]'
            )
            ELSE ''
          END`,
        })
        .from(documents)
        .where(
          and(
            isNull(documents.deletedAt),
            sql`(
              EXISTS (
                SELECT 1 FROM doc_permissions dp
                WHERE dp.doc_id = ${documents.id} AND dp.user_id = ${user.id}
              )
              OR EXISTS (
                SELECT 1 FROM workspace_members wm
                WHERE wm.workspace_id = ${documents.workspaceId} AND wm.user_id = ${user.id}
              )
            )`,
            sql`(
              ${searchVector} @@ ${tsQuery}
              OR ${documents.title} ILIKE ${likePattern} ESCAPE '\\'
            )`,
          ),
        )
        .orderBy(desc(sql`ts_rank(${searchVector}, ${tsQuery})`), desc(documents.updatedAt))
        .limit(20);

      res.status(200).json({ results: rows });
    }),
  );

  return router;
}
