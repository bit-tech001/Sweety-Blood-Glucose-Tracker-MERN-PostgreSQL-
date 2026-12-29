/**
 * Report cache layer.
 * Uses an in-memory TTL store keyed by userId and selectedDate, and invalidates
 * all entries for a user whenever a reading is added, edited, or deleted.
 * Ready to swap in a Redis client when REDIS_URL is configured.
 */

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 5 * 60 * 1000; // 5 minutes

class ReportCache {
  private store = new Map<string, CacheEntry<unknown>>();
  private userKeys = new Map<number, Set<string>>();

  private makeKey(userId: number, selectedDate: string): string {
    return `reports:${userId}:${selectedDate}`;
  }

  get<T>(userId: number, selectedDate: string): T | null {
    const key = this.makeKey(userId, selectedDate);
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      this.userKeys.get(userId)?.delete(key);
      return null;
    }
    return entry.value as T;
  }

  set<T>(
    userId: number,
    selectedDate: string,
    value: T,
    ttlMs: number = DEFAULT_TTL_MS
  ): void {
    const key = this.makeKey(userId, selectedDate);
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
    let keys = this.userKeys.get(userId);
    if (!keys) {
      keys = new Set<string>();
      this.userKeys.set(userId, keys);
    }
    keys.add(key);
  }

  invalidateUser(userId: number): void {
    const keys = this.userKeys.get(userId);
    if (!keys) return;
    for (const key of keys) {
      this.store.delete(key);
    }
    this.userKeys.delete(userId);
  }
}

export const reportCache = new ReportCache();
