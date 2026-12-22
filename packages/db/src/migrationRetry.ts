import type { Logger } from '@collabdocs/shared';

const MAX_ATTEMPTS = 6;
const INITIAL_RETRY_DELAY_MS = 1_000;
const MAX_RETRY_DELAY_MS = 10_000;

function isAdvisoryLockTimeout(error: unknown): boolean {
  if (!(error instanceof Error)) return false;

  const stderr = 'stderr' in error && typeof error.stderr === 'string' ? error.stderr : '';
  const details = `${error.message}\n${stderr}`;
  return (
    details.includes('P1002') &&
    /timed out trying to acquire a postgres advisory lock/i.test(details)
  );
}

export async function retryOnMigrationLock<T>(
  operation: () => Promise<T>,
  logger: Pick<Logger, 'warn'>,
  sleep: (milliseconds: number) => Promise<void> = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds)),
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isAdvisoryLockTimeout(error) || attempt >= MAX_ATTEMPTS) {
        throw error;
      }

      const delayMs = Math.min(INITIAL_RETRY_DELAY_MS * 2 ** (attempt - 1), MAX_RETRY_DELAY_MS);
      logger.warn(
        { attempt, nextAttempt: attempt + 1, delayMs },
        'Prisma migration lock is busy; retrying',
      );
      await sleep(delayMs);
    }
  }
}
