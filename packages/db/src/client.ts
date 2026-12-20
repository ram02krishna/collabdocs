import { Prisma, PrismaClient } from '@prisma/client';

export { Prisma, PrismaClient };
export type Database = PrismaClient;

export interface CommentAnchor {
  start: unknown;
  end: unknown;
  quote?: string;
}

export interface DbClient {
  db: Database;
  ping: () => Promise<boolean>;
  close: () => Promise<void>;
}

function withConnectionLimit(url: string, max?: number): string {
  if (!max) return url;
  try {
    const parsed = new URL(url);
    if (!parsed.searchParams.has('connection_limit')) {
      parsed.searchParams.set('connection_limit', String(max));
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

export function createDb(url: string, options?: { max?: number }): DbClient {
  const db = new PrismaClient({
    datasourceUrl: withConnectionLimit(url, options?.max),
  });
  return {
    db,
    ping: async () => {
      await db.$queryRaw`SELECT 1`;
      return true;
    },
    close: async () => {
      await db.$disconnect();
    },
  };
}
