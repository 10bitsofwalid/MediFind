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
import { requireAuth, requireAdminRole } from './middleware/authMiddleware';
import {
  meHandler,
  registerHandler,
  loginHandler,
  logoutHandler,
} from './controllers/authController';
import { getMedicinesHandler } from './controllers/stockController';
import {
  searchNearbyPharmaciesHandler,
  getPharmacyAvailabilityHandler,
} from './controllers/availabilityController';
import {
  getQualityThresholdsHandler,
  updateQualityThresholdsHandler,
  listPharmacyApplicationsHandler,
  approvePharmacyApplicationHandler,
  rejectPharmacyApplicationHandler,
  suspendPharmacyHandler,
  reactivatePharmacyHandler,
} from './controllers/adminController';

// Customer API app (Jawad) — mounted under /api/v1
import { app as customerApp } from './app';

// Load environment variables
dotenv.config({ quiet: true } as any);

export { validateEnvironment };

const envConfig = validateEnvironment();
const app = express();
const PORT = envConfig.port;
const MONGODB_URI = envConfig.mongoUri;

// Core Security & Request Parsing Middleware
app.use(helmet());
app.use(cors({ origin: envConfig.corsOrigins, credentials: true }));
app.use(express.json());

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

// =========================================================================
// Jawad's Customer API (mounted under /api/v1)
// =========================================================================
app.use('/api/v1', customerApp);

// =========================================================================
// main's Pharmacy-Ops Routes (guarded fail-closed when DB is unavailable in staging/production)
// =========================================================================

// Curated Catalogue Search
app.get('/medicines', requireDatabaseReady, getMedicinesHandler);
app.get('/api/medicines', requireDatabaseReady, getMedicinesHandler);
app.get('/medicines/search', requireDatabaseReady, getMedicinesHandler);
app.get('/api/medicines/search', requireDatabaseReady, getMedicinesHandler);

// Customer Proximity & Availability Discovery
app.get('/pharmacies/nearby', requireDatabaseReady, searchNearbyPharmaciesHandler);
app.get('/api/pharmacies/nearby', requireDatabaseReady, searchNearbyPharmaciesHandler);
app.get('/availability/search', requireDatabaseReady, searchNearbyPharmaciesHandler);
app.get('/api/availability/search', requireDatabaseReady, searchNearbyPharmaciesHandler);
app.get('/pharmacies/:pharmacyId/availability', requireDatabaseReady, getPharmacyAvailabilityHandler);
app.get('/api/pharmacies/:pharmacyId/availability', requireDatabaseReady, getPharmacyAvailabilityHandler);

// Admin Configuration Endpoints (restricted to authenticated ADMIN accounts)
app.get('/admin/settings/quality-thresholds', requireDatabaseReady, requireAuth, requireAdminRole, getQualityThresholdsHandler);
app.get('/api/admin/settings/quality-thresholds', requireDatabaseReady, requireAuth, requireAdminRole, getQualityThresholdsHandler);
app.patch('/admin/settings/quality-thresholds', requireDatabaseReady, requireAuth, requireAdminRole, updateQualityThresholdsHandler);
app.patch('/api/admin/settings/quality-thresholds', requireDatabaseReady, requireAuth, requireAdminRole, updateQualityThresholdsHandler);

// Admin Pharmacy Verification Queue (restricted to authenticated ADMIN accounts)
app.get('/admin/pharmacy-applications', requireDatabaseReady, requireAuth, requireAdminRole, listPharmacyApplicationsHandler);
app.get('/api/admin/pharmacy-applications', requireDatabaseReady, requireAuth, requireAdminRole, listPharmacyApplicationsHandler);
app.post('/admin/pharmacy-applications/:applicationId/approve', requireDatabaseReady, requireAuth, requireAdminRole, approvePharmacyApplicationHandler);
app.post('/api/admin/pharmacy-applications/:applicationId/approve', requireDatabaseReady, requireAuth, requireAdminRole, approvePharmacyApplicationHandler);
app.post('/admin/pharmacy-applications/:applicationId/reject', requireDatabaseReady, requireAuth, requireAdminRole, rejectPharmacyApplicationHandler);
app.post('/api/admin/pharmacy-applications/:applicationId/reject', requireDatabaseReady, requireAuth, requireAdminRole, rejectPharmacyApplicationHandler);
app.post('/admin/pharmacies/:pharmacyId/suspend', requireDatabaseReady, requireAuth, requireAdminRole, suspendPharmacyHandler);
app.post('/api/admin/pharmacies/:pharmacyId/suspend', requireDatabaseReady, requireAuth, requireAdminRole, suspendPharmacyHandler);
app.post('/admin/pharmacies/:pharmacyId/reactivate', requireDatabaseReady, requireAuth, requireAdminRole, reactivatePharmacyHandler);
app.post('/api/admin/pharmacies/:pharmacyId/reactivate', requireDatabaseReady, requireAuth, requireAdminRole, reactivatePharmacyHandler);

// Authentication & User Identity
app.post('/auth/register', requireDatabaseReady, registerHandler);
app.post('/api/auth/register', requireDatabaseReady, registerHandler);
app.post('/auth/login', requireDatabaseReady, loginHandler);
app.post('/api/auth/login', requireDatabaseReady, loginHandler);
app.post('/auth/logout', logoutHandler);
app.post('/api/auth/logout', logoutHandler);
app.get('/auth/me', requireDatabaseReady, requireAuth, meHandler);
app.get('/api/auth/me', requireDatabaseReady, requireAuth, meHandler);
app.get('/me', requireDatabaseReady, requireAuth, meHandler);
app.get('/api/me', requireDatabaseReady, requireAuth, meHandler);

// Pharmacy Owner Operations Namespace
app.use('/api/owner', requireDatabaseReady, ownerRouter);
app.use('/owner', requireDatabaseReady, ownerRouter);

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

  app.listen(PORT, () => {
    console.log(`[Server] MediFind Unified Backend listening on http://localhost:${PORT} (env: ${envConfig.nodeEnv})`);
    console.log(`[Server] Customer API: http://localhost:${PORT}/api/v1`);
    console.log(`[Server] Liveness check: http://localhost:${PORT}/api/health`);
    console.log(`[Server] Readiness check: http://localhost:${PORT}/api/ready`);
  });
}

const isRunningTestsOrScript =
  process.env.NODE_ENV === 'test' ||
  Boolean(process.env.JEST_WORKER_ID) ||
  process.argv.some((arg) => arg.includes('test') || arg.includes('walkthrough') || arg.includes('seed'));

if (require.main === module && !isRunningTestsOrScript) {
  void startServer();
}

export default app;
