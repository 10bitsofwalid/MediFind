// backend/src/middleware/rateLimit.ts
import rateLimit from 'express-rate-limit';

function shouldSkipRateLimit(): boolean {
  return process.env.NODE_ENV === 'test' || Boolean(process.env.JEST_WORKER_ID);
}

function buildRateLimitResponse(message: string) {
  return {
    success: false,
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message,
    },
  };
}

/**
 * Strict limiter for authentication & credential mutation routes to mitigate brute-force attempts.
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: shouldSkipRateLimit,
  message: buildRateLimitResponse('Too many authentication attempts. Please try again in a few minutes.'),
});

/**
 * Limiter for public discovery & search routes.
 */
export const publicDiscoveryRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: shouldSkipRateLimit,
  message: buildRateLimitResponse('Too many search requests. Please wait a moment and try again.'),
});

/**
 * Limiter for authenticated write & administrative endpoints.
 */
export const apiWriteRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: shouldSkipRateLimit,
  message: buildRateLimitResponse('Request rate limit exceeded. Please slow down and try again.'),
});
