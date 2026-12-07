// backend/src/utils/authCache.ts
import { User } from '../models/User';

export interface CachedAuthUser {
  _id?: unknown;
  status?: string;
  isSynthetic?: boolean;
  isDemoData?: boolean;
  demoSeedBatchId?: string | null;
  demoExpiresAt?: Date | string | null;
  tokenVersion?: number;
  email?: string;
  name?: string;
  role?: string;
}

const AUTH_CACHE_TTL_MS = 15_000;
const AUTH_CACHE_MAX_ENTRIES = 2_000;
const authUserCache = new Map<string, { value: CachedAuthUser | null; expiresAt: number }>();

function isCacheEnabled(): boolean {
  return process.env.NODE_ENV !== 'test' && !process.env.JEST_WORKER_ID;
}

/**
 * Fetches authoritative user authentication state with a short-TTL bounded cache
 * in non-test environments to avoid a MongoDB Atlas round-trip on every request.
 */
export async function getAuthoritativeAuthUser(userId: string): Promise<CachedAuthUser | null> {
  const key = userId.trim();
  if (!key) return null;

  const cacheEnabled = isCacheEnabled();
  const now = Date.now();

  if (cacheEnabled) {
    const cached = authUserCache.get(key);
    if (cached) {
      if (cached.expiresAt > now) {
        // Refresh insertion order for LRU eviction
        authUserCache.delete(key);
        authUserCache.set(key, cached);
        return cached.value;
      }
      authUserCache.delete(key);
    }
  }

  const dbUser = (await User.findById(key)
    .select('status isSynthetic isDemoData demoSeedBatchId demoExpiresAt tokenVersion email name role')
    .lean()) as CachedAuthUser | null;

  if (cacheEnabled) {
    if (authUserCache.size >= AUTH_CACHE_MAX_ENTRIES) {
      const oldestKey = authUserCache.keys().next().value;
      if (oldestKey !== undefined) {
        authUserCache.delete(oldestKey);
      }
    }
    authUserCache.set(key, {
      value: dbUser,
      expiresAt: now + AUTH_CACHE_TTL_MS,
    });
  }

  return dbUser;
}

export function invalidateUserAuthCache(userId?: string): void {
  if (!userId) {
    authUserCache.clear();
    return;
  }
  authUserCache.delete(String(userId).trim());
}
