// backend/src/server.ts
// Merged: main (pharmacy-ops full server) + Jawad (customer API startup)
// This file is the MAIN SERVER used for production/development/staging.
// Jawad's customer routes are mounted via app.ts; main's pharmacy-ops routes remain.
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import {
  getCorsOrigins,
  hasMongoUriPlaceholder,
  isFailClosedEnvironment,
  sanitizeConnectionError,
  validateEnvironment,
} from './config/env';
import {
  connectAndVerifyDatabase,
  getLivenessPayload,
  getReadinessResult,
  isDatabaseOperational,
  isDatabaseUnavailableError,
  requireDatabaseReady,
  resetDatabaseReadiness,
  syncAllDatabaseIndexes,
} from './config/database';
import { isValidationError } from './validation/validationError';
import { AuthorizationError } from './auth/ownership';
import { ApplicationError } from './utils/errors';
import ownerRouter from './routes/ownerRoutes';
import adminRouter from './routes/adminRoutes';
import realtimeRouter from './routes/realtimeRoutes';
import { closeAllRealtimeClients } from './realtime/realtimeService';
import { requireAuth, requireAdminRole } from './middleware/authMiddleware';
import {
  authRateLimiter,
  publicDiscoveryRateLimiter,
  apiWriteRateLimiter,
} from './middleware/rateLimit';
import { runReservationExpiryCheck } from './jobs/expiryJob';
import { getQualityThresholds } from './services/systemSettingService';
import {
  meHandler,
  registerHandler,
  loginHandler,
  logoutHandler,
  ensureDefaultDevAdmin,
} from './controllers/authController';
import { getMedicinesHandler } from './controllers/stockController';
import {
  searchNearbyPharmaciesHandler,
  getPharmacyAvailabilityHandler,
  listPublicPharmaciesHandler,
  getPublicPharmacyProfileHandler,
} from './controllers/availabilityController';
import {
  submitStockReportHandler,
  listAdminStockReportsHandler,
  resolveAdminStockReportHandler,
} from './controllers/stockReportController';

// Customer API router (Jawad) — mounted directly under /api/v1
import { customerV1Router } from './customerRouter';
import { ensureServerlessDatabaseReady } from './config/serverlessDb';

// Load environment variables
dotenv.config({ quiet: true } as any);

export { validateEnvironment };

const isServerlessRuntime =
  process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);

function resolveInitialEnvConfig() {
  try {
    return validateEnvironment();
  } catch (err) {
    if (!isServerlessRuntime) {
      throw err;
    }
    console.error(
      `[Serverless Config] Environment validation deferred: ${sanitizeConnectionError(err)}`
    );
    return {
      port: Number.parseInt(process.env.PORT || '5000', 10) || 5000,
      nodeEnv: process.env.NODE_ENV || 'production',
      mongoUri: (process.env.MONGODB_URI || '').trim(),
      databaseName: 'medifind',
      jwtSecret: '',
      corsOrigins: getCorsOrigins(),
      allowSyntheticFallback: false,
      isFailClosed: isFailClosedEnvironment(),
    };
  }
}

const envConfig = resolveInitialEnvConfig();
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const PORT = envConfig.port;
const MONGODB_URI = envConfig.mongoUri;

// Core Security & Request Parsing Middleware
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      callback(null, getCorsOrigins().includes(origin));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

if (isServerlessRuntime) {
  app.use(async (_req: Request, _res: Response, next: NextFunction) => {
    try {
      await ensureServerlessDatabaseReady();
    } catch (err) {
      const safeMsg = sanitizeConnectionError(err);
      if (isFailClosedEnvironment()) {
        console.error(`[Vercel Serverless] Database connection error: ${safeMsg}`);
      } else {
        console.warn(`[Vercel Serverless] Running without MongoDB: ${safeMsg}`);
      }
    }
    next();
  });
}

// Edge CDN & browser caching directives (public catalog vs private/auth endpoints)
app.use((req: Request, res: Response, next: NextFunction) => {
  const pathLower = req.path.toLowerCase();
  if (
    req.method === 'GET' &&
    (pathLower === '/medicines' ||
      pathLower === '/api/medicines' ||
      pathLower === '/medicines/search' ||
      pathLower === '/api/medicines/search' ||
      pathLower === '/config/thresholds' ||
      pathLower === '/api/config/thresholds' ||
      pathLower === '/api/v1/medicines' ||
      pathLower === '/api/v1/config/thresholds')
  ) {
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
  } else if (
    pathLower.startsWith('/auth') ||
    pathLower.startsWith('/api/auth') ||
    pathLower.startsWith('/owner') ||
    pathLower.startsWith('/api/owner') ||
    pathLower.startsWith('/admin') ||
    pathLower.startsWith('/api/admin') ||
    pathLower.startsWith('/api/v1/auth') ||
    pathLower.startsWith('/api/v1/users') ||
    pathLower.startsWith('/api/v1/reservations') ||
    pathLower.startsWith('/api/v1/subscriptions') ||
    pathLower.startsWith('/api/v1/saved-medicines') ||
    pathLower.startsWith('/api/v1/search-history') ||
    pathLower.startsWith('/api/v1/reports') ||
    pathLower.startsWith('/realtime') ||
    pathLower.startsWith('/api/realtime')
  ) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

// Privacy-Preserving Structured Request Logging
app.use((req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  const rawReqId = req.headers['x-request-id'];
  const requestId = Array.isArray(rawReqId)
    ? rawReqId[0]
    : rawReqId || `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  res.setHeader('X-Request-Id', requestId);

  res.on('finish', () => {
    const durationMs = Date.now() - start;
    if (process.env.NODE_ENV !== 'test') {
      const statusGroup = Math.floor(res.statusCode / 100);
      const level = statusGroup === 5 ? 'ERROR' : statusGroup === 4 ? 'WARN' : 'INFO';
      console.log(`[HTTP ${level}] ${req.method} ${req.path} ${res.statusCode} ${durationMs}ms (id: ${requestId})`);
    }
  });

  next();
});

app.get('/', (_req: Request, res: Response) => {
  res.json({
    name: 'MediFind Backend API (Unified)',
    version: '1.0.0',
    status: 'online',
    timestamp: new Date().toISOString(),
    endpoints: {
      health: '/api/health',
      ready: '/api/ready',
      customerAPI: '/api/v1',
      pharmacy: '/api/owner/pharmacy',
      inventory: '/api/owner/inventory',
      application: '/api/owner/pharmacy-application',
      medicines: '/api/medicines',
      adminVerification: '/api/admin/pharmacy-applications',
      realtimeStream: '/api/realtime/stream',
    },
  });
});

// Liveness probes (always 200 while server process is running; never expose secrets)
app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json(getLivenessPayload('MediFind Backend (Unified)'));
});
app.get('/api/health', (_req: Request, res: Response) => {
  res.status(200).json(getLivenessPayload('MediFind Backend (Unified)'));
});
app.get('/live', (_req: Request, res: Response) => {
  res.status(200).json(getLivenessPayload('MediFind Backend (Unified)'));
});
app.get('/api/live', (_req: Request, res: Response) => {
  res.status(200).json(getLivenessPayload('MediFind Backend (Unified)'));
});

// Readiness probes (503 in staging/production unless MongoDB is connected, pingable, and indexes are synced)
async function readinessHandler(_req: Request, res: Response): Promise<void> {
  const result = await getReadinessResult();
  res.status(result.httpStatus).json(result.payload);
}

app.get('/ready', readinessHandler);
app.get('/api/ready', readinessHandler);
app.get('/health/ready', readinessHandler);
app.get('/api/health/ready', readinessHandler);

app.get('/config/thresholds', requireDatabaseReady, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const thresholds = await getQualityThresholds();
    res.status(200).json({ data: thresholds });
  } catch (err) {
    next(err);
  }
});
app.get('/api/config/thresholds', requireDatabaseReady, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const thresholds = await getQualityThresholds();
    res.status(200).json({ data: thresholds });
  } catch (err) {
    next(err);
  }
});

// Optional Vercel Cron / Scheduler endpoint for reservation expiry sweeps
app.get('/api/cron/expire-reservations', requireDatabaseReady, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const cronSecret = (process.env.CRON_SECRET || '').trim();
    if (cronSecret) {
      const auth = req.headers.authorization || '';
      if (auth !== `Bearer ${cronSecret}`) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid cron authorization.' } });
        return;
      }
    }
    const expiredCount = await runReservationExpiryCheck();
    res.status(200).json({ ok: true, expiredCount, timestamp: new Date().toISOString() });
  } catch (err) {
    next(err);
  }
});

// =========================================================================
// Jawad's Customer API (mounted under /api/v1)
// =========================================================================
app.use('/api/v1', requireDatabaseReady, customerV1Router);

// =========================================================================
// main's Pharmacy-Ops Routes (guarded fail-closed when DB is unavailable in staging/production)
// =========================================================================

// Curated Catalogue Search
app.get('/medicines', publicDiscoveryRateLimiter, requireDatabaseReady, getMedicinesHandler);
app.get('/api/medicines', publicDiscoveryRateLimiter, requireDatabaseReady, getMedicinesHandler);
app.get('/medicines/search', publicDiscoveryRateLimiter, requireDatabaseReady, getMedicinesHandler);
app.get('/api/medicines/search', publicDiscoveryRateLimiter, requireDatabaseReady, getMedicinesHandler);

// Customer Proximity & Availability Discovery
app.get('/pharmacies', publicDiscoveryRateLimiter, requireDatabaseReady, listPublicPharmaciesHandler);
app.get('/api/pharmacies', publicDiscoveryRateLimiter, requireDatabaseReady, listPublicPharmaciesHandler);
app.get('/pharmacies/nearby', publicDiscoveryRateLimiter, requireDatabaseReady, searchNearbyPharmaciesHandler);
app.get('/api/pharmacies/nearby', publicDiscoveryRateLimiter, requireDatabaseReady, searchNearbyPharmaciesHandler);
app.get('/pharmacies/:pharmacyId', publicDiscoveryRateLimiter, requireDatabaseReady, getPublicPharmacyProfileHandler);
app.get('/api/pharmacies/:pharmacyId', publicDiscoveryRateLimiter, requireDatabaseReady, getPublicPharmacyProfileHandler);
app.get('/availability/search', publicDiscoveryRateLimiter, requireDatabaseReady, searchNearbyPharmaciesHandler);
app.get('/api/availability/search', publicDiscoveryRateLimiter, requireDatabaseReady, searchNearbyPharmaciesHandler);
app.get('/pharmacies/:pharmacyId/availability', publicDiscoveryRateLimiter, requireDatabaseReady, getPharmacyAvailabilityHandler);
app.get('/api/pharmacies/:pharmacyId/availability', publicDiscoveryRateLimiter, requireDatabaseReady, getPharmacyAvailabilityHandler);

// Admin Governance, Verification, Catalogue, Reports & Settings (restricted to authenticated ADMIN accounts)
app.use('/admin', apiWriteRateLimiter, requireDatabaseReady, adminRouter);
app.use('/api/admin', apiWriteRateLimiter, requireDatabaseReady, adminRouter);

// Customer Stock Discrepancy Reports & Admin Moderation
app.post('/stock-reports', apiWriteRateLimiter, requireDatabaseReady, submitStockReportHandler);
app.post('/api/stock-reports', apiWriteRateLimiter, requireDatabaseReady, submitStockReportHandler);
app.get('/admin/stock-reports', apiWriteRateLimiter, requireDatabaseReady, requireAuth, requireAdminRole, listAdminStockReportsHandler);
app.get('/api/admin/stock-reports', apiWriteRateLimiter, requireDatabaseReady, requireAuth, requireAdminRole, listAdminStockReportsHandler);
app.post('/admin/stock-reports/:reportId/resolve', apiWriteRateLimiter, requireDatabaseReady, requireAuth, requireAdminRole, resolveAdminStockReportHandler);
app.post('/api/admin/stock-reports/:reportId/resolve', apiWriteRateLimiter, requireDatabaseReady, requireAuth, requireAdminRole, resolveAdminStockReportHandler);

// Authentication & User Identity
app.post('/auth/register', authRateLimiter, requireDatabaseReady, registerHandler);
app.post('/api/auth/register', authRateLimiter, requireDatabaseReady, registerHandler);
app.post('/auth/login', authRateLimiter, requireDatabaseReady, loginHandler);
app.post('/api/auth/login', authRateLimiter, requireDatabaseReady, loginHandler);
app.post('/auth/logout', logoutHandler);
app.post('/api/auth/logout', logoutHandler);
app.get('/auth/me', requireDatabaseReady, requireAuth, meHandler);
app.get('/api/auth/me', requireDatabaseReady, requireAuth, meHandler);
app.get('/me', requireDatabaseReady, requireAuth, meHandler);
app.get('/api/me', requireDatabaseReady, requireAuth, meHandler);

// Pharmacy Owner Operations Namespace
app.use('/api/owner', apiWriteRateLimiter, requireDatabaseReady, ownerRouter);
app.use('/owner', apiWriteRateLimiter, requireDatabaseReady, ownerRouter);

// Authenticated Real-Time SSE Event Stream
app.use('/api/realtime', requireDatabaseReady, realtimeRouter);
app.use('/realtime', requireDatabaseReady, realtimeRouter);

// Standard 404 Handler
app.use((req: Request, res: Response) => {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `The requested endpoint ${req.method} ${req.path} was not found on this server.`,
    },
  });
});

// Global Error Handler (never leaks MongoDB URIs, credentials, or internal details in staging/production)
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    res.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'Malformed JSON payload in request body.' } });
    return;
  }

  if (err && typeof err === 'object' && 'code' in err && (err as { code?: number }).code === 11000) {
    res.status(409).json({ error: { code: 'CONFLICT', message: 'A duplicate record already exists in the system.' } });
    return;
  }

  if (isDatabaseUnavailableError(err)) {
    resetDatabaseReadiness();
    res.status(503).json({
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'Database temporarily unavailable. Please try again shortly.',
      },
    });
    return;
  }

  if (isValidationError(err)) {
    res.status(err.status || 422).json(err.toJSON());
    return;
  }

  if (err instanceof mongoose.Error.ValidationError) {
    res.status(422).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: err.message || 'Validation failed.',
      },
    });
    return;
  }

  if (err instanceof AuthorizationError) {
    res.status(err.status || 403).json(err.toJSON());
    return;
  }

  if (err instanceof ApplicationError) {
    res.status(err.status || 400).json(err.toJSON());
    return;
  }

  if (err && typeof err === 'object' && 'code' in err && 'status' in err) {
    const e = err as { status?: number; code?: string; message?: string; fields?: Record<string, string> };
    const status = e.status || 500;
    const safeMessage =
      isFailClosedEnvironment() && status >= 500
        ? 'An unexpected internal server error occurred.'
        : sanitizeConnectionError(e.message || 'An error occurred.');
    res.status(status).json({
      error: {
        code: e.code || 'SERVER_ERROR',
        message: safeMessage,
        ...(e.fields ? { fields: e.fields } : {}),
      },
    });
    return;
  }

  const message = isFailClosedEnvironment()
    ? 'An unexpected internal server error occurred.'
    : sanitizeConnectionError(err instanceof Error ? err.message : 'An unexpected internal server error occurred.');

  res.status(500).json({ error: { code: 'SERVER_ERROR', message } });
});

export async function syncDatabaseIndexes(): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    await syncAllDatabaseIndexes();
    console.log('[Database] Mongoose schema indexes verified and synchronized safely.');
  }
}

async function startServer() {
  let reconnectTimer: NodeJS.Timeout | null = null;
  let reconnecting = false;

  const scheduleStagingReconnect = () => {
    if (reconnectTimer || !envConfig.isFailClosed) return;
    reconnectTimer = setInterval(() => {
      if (isDatabaseOperational()) {
        if (reconnectTimer) {
          clearInterval(reconnectTimer);
          reconnectTimer = null;
        }
        return;
      }
      if (reconnecting) return;
      reconnecting = true;
      void connectAndVerifyDatabase(MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
        .then(() => {
          console.log(
            `[Database] Connected to MongoDB database "${envConfig.databaseName}" (env: ${envConfig.nodeEnv}).`
          );
          if (reconnectTimer) {
            clearInterval(reconnectTimer);
            reconnectTimer = null;
          }
        })
        .catch((err: unknown) => {
          console.warn(
            `[Database] Reconnect attempt failed for "${envConfig.databaseName}": ${sanitizeConnectionError(err)}`
          );
        })
        .finally(() => {
          reconnecting = false;
        });
    }, 5000);
    if (typeof reconnectTimer.unref === 'function') {
      reconnectTimer.unref();
    }
  };

  if (hasMongoUriPlaceholder(MONGODB_URI)) {
    console.warn(
      '[Database] MONGODB_URI still contains an unreplaced credential placeholder (<db_password>). Update backend/.env with your database password to connect.'
    );
    console.warn('[Database] Server running with synthetic fixtures in development fallback mode.');
  } else {
    try {
      await connectAndVerifyDatabase(MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
      console.log(
        `[Database] Connected to MongoDB database "${envConfig.databaseName}" (env: ${envConfig.nodeEnv}).`
      );
    } catch (err: unknown) {
      const safeMsg = sanitizeConnectionError(err);
      if (envConfig.isFailClosed) {
        console.error(
          `[Database] MongoDB unavailable for ${envConfig.nodeEnv} database "${envConfig.databaseName}": ${safeMsg}`
        );
        console.error(
          '[Database] Synthetic fallback is disabled. Readiness will return 503 until database connectivity and index checks succeed.'
        );
        scheduleStagingReconnect();
      } else {
        console.warn(`[Database] MongoDB offline: ${safeMsg}`);
        console.warn('[Database] Server running with synthetic fixtures in development fallback mode.');
      }
    }
  }

  await ensureDefaultDevAdmin().catch(() => undefined);

  const httpServer = app.listen(PORT, () => {
    console.log(`[Server] MediFind Unified Backend listening on http://localhost:${PORT} (env: ${envConfig.nodeEnv})`);
    console.log(`[Server] Customer API: http://localhost:${PORT}/api/v1`);
    console.log(`[Server] Liveness check: http://localhost:${PORT}/api/health`);
    console.log(`[Server] Readiness check: http://localhost:${PORT}/api/ready`);
  });
  // Align keep-alive timeouts above standard 60s reverse-proxy / load-balancer idle timeouts
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;

  const expiryInterval = setInterval(() => {
    void runReservationExpiryCheck();
  }, 5 * 60 * 1000);
  if (typeof expiryInterval.unref === 'function') {
    expiryInterval.unref();
  }

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Server] Received ${signal}; shutting down gracefully...`);
    if (reconnectTimer) {
      clearInterval(reconnectTimer);
      reconnectTimer = null;
    }
    clearInterval(expiryInterval);
    closeAllRealtimeClients();

    const forceExitTimer = setTimeout(() => {
      console.error('[Server] Forced shutdown after timeout.');
      process.exit(1);
    }, 10000);
    if (typeof forceExitTimer.unref === 'function') {
      forceExitTimer.unref();
    }

    httpServer.close(() => {
      void mongoose
        .disconnect()
        .catch(() => undefined)
        .finally(() => {
          clearTimeout(forceExitTimer);
          process.exit(0);
        });
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

const isRunningTestsOrScript =
  process.env.NODE_ENV === 'test' ||
  Boolean(process.env.JEST_WORKER_ID) ||
  process.argv.some((arg) => arg.includes('test') || arg.includes('walkthrough') || arg.includes('seed'));

if (require.main === module && !isRunningTestsOrScript) {
  void startServer();
}

export default app;
