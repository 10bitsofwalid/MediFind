// backend/src/config/database.ts
import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import {
  isFailClosedEnvironment,
  normalizeNodeEnv,
  sanitizeConnectionError,
} from './env';
import { ApplicationError } from '../utils/errors';
import { User } from '../models/User';
import { Pharmacy } from '../models/Pharmacy';
import { PharmacyApplication } from '../models/PharmacyApplication';
import { Medicine } from '../models/Medicine';
import { Stock } from '../models/Stock';
import { StockHistory } from '../models/StockHistory';
import { SystemSetting } from '../models/SystemSetting';
import { Reservation } from '../models/Reservation';
import { AlertSubscription } from '../models/AlertSubscription';
import { DiscrepancyReport } from '../models/DiscrepancyReport';
import { StockReport } from '../models/StockReport';
import { AuditLog } from '../models/AuditLog';
import { PharmacyReview } from '../models/PharmacyReview';
import { SavedMedicine } from '../models/SavedMedicine';
import { SearchHistory } from '../models/SearchHistory';
import { PrivacyRequest } from '../models/PrivacyRequest';

let indexesSynchronized = false;
let startupChecksCompleted = false;
let listenersRegistered = false;
let activeVerificationPromise: Promise<void> | null = null;

export type DatabaseConnectionState =
  | 'disconnected'
  | 'connected'
  | 'connecting'
  | 'disconnecting';

export function getDatabaseConnectionStateString(): DatabaseConnectionState {
  switch (mongoose.connection.readyState) {
    case 1:
      return 'connected';
    case 2:
      return 'connecting';
    case 3:
      return 'disconnecting';
    default:
      return 'disconnected';
  }
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}

export function areStartupChecksCompleted(): boolean {
  return startupChecksCompleted && indexesSynchronized;
}

export function resetDatabaseReadiness(): void {
  indexesSynchronized = false;
  startupChecksCompleted = false;
}

/**
 * Returns true when the application can safely serve database-dependent requests.
 * In fail-closed environments (staging/production), requires an active connection
 * AND completed startup/index verification checks.
 */
export function isDatabaseOperational(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!isFailClosedEnvironment(env)) {
    return isDatabaseConnected();
  }
  return isDatabaseConnected() && startupChecksCompleted && indexesSynchronized;
}

/**
 * Non-destructively synchronizes required Mongoose schema indexes across all models.
 */
export async function syncAllDatabaseIndexes(): Promise<void> {
  if (mongoose.connection.readyState !== 1) {
    throw new ApplicationError(
      'Cannot synchronize database indexes while MongoDB is disconnected.',
      'DATABASE_UNAVAILABLE',
      503
    );
  }

  await Promise.all([
    User.init(),
    Pharmacy.init(),
    PharmacyApplication.init(),
    Medicine.init(),
    Stock.init(),
    StockHistory.init(),
    SystemSetting.init(),
    Reservation.init(),
    AlertSubscription.init(),
    DiscrepancyReport.init(),
    StockReport.init(),
    AuditLog.init(),
    PharmacyReview.init(),
    SavedMedicine.init(),
    SearchHistory.init(),
    PrivacyRequest.init(),
  ]);
}

/**
 * Performs a lightweight ping on the active database (without requiring admin DB privileges).
 */
export async function pingDatabase(timeoutMs: number = 1500): Promise<boolean> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    resetDatabaseReadiness();
    return false;
  }

  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      mongoose.connection.db.command({ ping: 1 }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('Database ping timed out.'));
        }, timeoutMs);
        if (typeof timer.unref === 'function') {
          timer.unref();
        }
      }),
    ]);
    return true;
  } catch {
    resetDatabaseReadiness();
    return false;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * Verifies real database connectivity and synchronizes all required schema indexes
 * before allowing staging/production readiness to report healthy.
 */
export async function verifyDatabaseReadiness(): Promise<void> {
  if (activeVerificationPromise) {
    return activeVerificationPromise;
  }

  activeVerificationPromise = (async () => {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
      resetDatabaseReadiness();
      throw new ApplicationError(
        'Database service is currently unavailable.',
        'DATABASE_UNAVAILABLE',
        503
      );
    }

    try {
      await mongoose.connection.db.command({ ping: 1 });
      await syncAllDatabaseIndexes();
      indexesSynchronized = true;
      startupChecksCompleted = true;
      if (normalizeNodeEnv(process.env.NODE_ENV) !== 'test') {
        console.log('[Database] Schema indexes verified and database readiness confirmed.');
      }
    } catch (err: unknown) {
      resetDatabaseReadiness();
      const safeMsg = sanitizeConnectionError(err);
      if (normalizeNodeEnv(process.env.NODE_ENV) !== 'test') {
        console.error(`[Database] Readiness verification failed: ${safeMsg}`);
      }
      throw new ApplicationError(
        'Database service is currently unavailable.',
        'DATABASE_UNAVAILABLE',
        503
      );
    }
  })();

  try {
    await activeVerificationPromise;
  } finally {
    activeVerificationPromise = null;
  }
}

/**
 * Registers Mongoose lifecycle listeners once to invalidate readiness on disconnect
 * and re-verify checks upon automatic reconnection.
 */
export function registerDatabaseConnectionListeners(): void {
  if (listenersRegistered) return;
  listenersRegistered = true;

  mongoose.connection.on('disconnected', () => {
    resetDatabaseReadiness();
    if (normalizeNodeEnv(process.env.NODE_ENV) !== 'test') {
      console.warn('[Database] MongoDB disconnected; readiness marked unavailable.');
    }
  });

  mongoose.connection.on('close', () => {
    resetDatabaseReadiness();
  });

  mongoose.connection.on('error', (err: unknown) => {
    resetDatabaseReadiness();
    if (normalizeNodeEnv(process.env.NODE_ENV) !== 'test') {
      console.error(`[Database] MongoDB connection error: ${sanitizeConnectionError(err)}`);
    }
  });

  mongoose.connection.on('reconnected', () => {
    if (normalizeNodeEnv(process.env.NODE_ENV) !== 'test') {
      console.log('[Database] MongoDB reconnected; verifying readiness and indexes...');
    }
    void verifyDatabaseReadiness().catch(() => {
      // Readiness stays unavailable until verification succeeds
    });
  });
}

export interface DatabaseConnectOptions {
  serverSelectionTimeoutMS?: number;
  maxPoolSize?: number;
  minPoolSize?: number;
}

/**
 * Connects to MongoDB with production-tuned connection pooling, compression, and timeouts,
 * then runs startup verification checks (ping + index sync).
 */
export async function connectAndVerifyDatabase(
  mongoUri: string,
  options: DatabaseConnectOptions = {}
): Promise<void> {
  registerDatabaseConnectionListeners();
  resetDatabaseReadiness();

  const nodeEnv = normalizeNodeEnv(process.env.NODE_ENV);
  const isVercel = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
  const defaultMaxPool = isVercel ? '5' : '20';
  const envMaxPool = Number.parseInt(process.env.MONGO_MAX_POOL_SIZE || defaultMaxPool, 10);
  const maxPoolSize =
    options.maxPoolSize ?? (Number.isFinite(envMaxPool) && envMaxPool > 0 ? envMaxPool : 5);
  const envMinPool = Number.parseInt(
    process.env.MONGO_MIN_POOL_SIZE || (nodeEnv === 'test' || isVercel ? '0' : '2'),
    10
  );
  const minPoolSize =
    options.minPoolSize ??
    (Number.isFinite(envMinPool) && envMinPool >= 0 ? Math.min(envMinPool, maxPoolSize) : 0);

  await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: options.serverSelectionTimeoutMS ?? 10000,
    connectTimeoutMS: 10000,
    socketTimeoutMS: 45000,
    maxPoolSize,
    minPoolSize,
    maxIdleTimeMS: isVercel ? 15000 : 30000,
    heartbeatFrequencyMS: 10000,
    compressors: ['zlib'],
    autoIndex: nodeEnv !== 'production',
  });

  await verifyDatabaseReadiness();
}

/**
 * Throws 503 DATABASE_UNAVAILABLE when running in a fail-closed environment
 * and the database is disconnected or startup checks have not completed.
 */
export function assertDatabaseAvailable(env: NodeJS.ProcessEnv = process.env): void {
  if (!isFailClosedEnvironment(env)) {
    return;
  }
  if (!isDatabaseOperational(env)) {
    throw new ApplicationError(
      'Database service is currently unavailable. Please try again later.',
      'DATABASE_UNAVAILABLE',
      503
    );
  }
}

/**
 * Express middleware enforcing fail-closed behavior on database-dependent routes
 * in staging and production.
 */
export function requireDatabaseReady(_req: Request, res: Response, next: NextFunction): void {
  if (isFailClosedEnvironment() && !isDatabaseOperational()) {
    res.status(503).json({
      success: false,
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'Database service is currently unavailable. Please try again later.',
      },
    });
    return;
  }
  next();
}

/**
 * Detects MongoDB / Mongoose connectivity failures so in-flight outages fail closed with 503.
 */
export function isDatabaseUnavailableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  if (err instanceof ApplicationError && err.code === 'DATABASE_UNAVAILABLE') {
    return true;
  }
  const name = 'name' in err ? String((err as { name?: unknown }).name) : '';
  const message = 'message' in err ? String((err as { message?: unknown }).message) : '';

  if (
    name === 'MongoNetworkError' ||
    name === 'MongoServerSelectionError' ||
    name === 'MongoNotConnectedError' ||
    name === 'MongooseServerSelectionError' ||
    name === 'MongoNetworkTimeoutError' ||
    name === 'MongoTopologyClosedError'
  ) {
    return true;
  }

  return /ECONNREFUSED|ENOTFOUND|Client must be connected|Topology is closed|server selection timed out|buffering timed out/i.test(
    message
  );
}

/**
 * Builds non-sensitive liveness payload (process alive).
 */
export function getLivenessPayload(
  serviceName: string = 'MediFind Backend (Unified)',
  options: { preserveOkStatusInNonFailClosed?: boolean } = {}
) {
  const nodeEnv = normalizeNodeEnv(process.env.NODE_ENV);
  const failClosed = isFailClosedEnvironment();
  const dbState = getDatabaseConnectionStateString();
  const dbConnected = isDatabaseConnected();
  const ready = failClosed ? isDatabaseOperational() : true;
  const mode = dbConnected
    ? 'mongodb'
    : failClosed
    ? 'unavailable'
    : 'synthetic_development_fallback';

  const status = options.preserveOkStatusInNonFailClosed && !failClosed
    ? 'ok'
    : dbConnected
    ? 'ok'
    : 'degraded';

  return {
    status,
    env: nodeEnv,
    mode,
    database: dbState,
    ready,
    checks: {
      process: 'ok',
      database: dbState,
      indexes: indexesSynchronized ? 'ready' : 'pending',
    },
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    service: serviceName,
  };
}

/**
 * Computes readiness probe status and non-sensitive JSON payload.
 * In staging/production, verifies active connection, completed startup index checks, and live ping.
 */
export async function getReadinessResult(): Promise<{
  httpStatus: 200 | 503;
  payload: Record<string, unknown>;
}> {
  const nodeEnv = normalizeNodeEnv(process.env.NODE_ENV);
  const failClosed = isFailClosedEnvironment();
  const dbState = getDatabaseConnectionStateString();

  if (!failClosed) {
    const dbConnected = isDatabaseConnected();
    return {
      httpStatus: 200,
      payload: {
        ready: true,
        status: 'ready',
        env: nodeEnv,
        database: dbState,
        mode: dbConnected ? 'mongodb' : 'synthetic_development_fallback',
        checks: {
          database: dbState,
          indexes: indexesSynchronized ? 'ready' : 'not_required_in_fallback',
          startup: 'completed',
        },
        uptime: process.uptime(),
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      },
    };
  }

  let pingOk = false;
  if (isDatabaseConnected() && startupChecksCompleted && indexesSynchronized) {
    pingOk = await pingDatabase(1500);
  }

  const currentDbState = getDatabaseConnectionStateString();
  const ready =
    isDatabaseConnected() && startupChecksCompleted && indexesSynchronized && pingOk;

  if (ready) {
    return {
      httpStatus: 200,
      payload: {
        ready: true,
        status: 'ready',
        env: nodeEnv,
        database: 'connected',
        mode: 'mongodb',
        checks: {
          database: 'connected',
          indexes: 'ready',
          startup: 'completed',
        },
        uptime: process.uptime(),
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      },
    };
  }

  return {
    httpStatus: 503,
    payload: {
      ready: false,
      status: 'not_ready',
      code: 'DATABASE_UNAVAILABLE',
      env: nodeEnv,
      database: currentDbState,
      mode: 'unavailable',
      checks: {
        database: currentDbState,
        indexes: indexesSynchronized ? 'ready' : 'pending',
        startup: startupChecksCompleted ? 'completed' : 'incomplete',
      },
      uptime: process.uptime(),
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    },
  };
}
