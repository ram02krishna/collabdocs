export interface TicketStore {
  /**
   * Attempts to mark a ticket jti as used for ttlSeconds.
   * Returns true if this is the first use, false if already consumed.
   */
  consumeOnce(jti: string, ttlSeconds: number): Promise<boolean>;
}

export class MemoryTicketStore implements TicketStore {
  private readonly used = new Map<string, number>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  async consumeOnce(jti: string, ttlSeconds: number): Promise<boolean> {
    const current = this.now();
    // Opportunistically prune expired entries.
    for (const [key, expiresAt] of this.used) {
      if (expiresAt <= current) {
        this.used.delete(key);
      }
    }

    const existingExpiry = this.used.get(jti);
    if (existingExpiry !== undefined && existingExpiry > current) {
      return false;
    }

    this.used.set(jti, current + ttlSeconds * 1000);
    return true;
  }
}
