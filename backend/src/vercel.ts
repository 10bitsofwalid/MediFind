// backend/src/vercel.ts
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import app from './server';
import {
  connectAndVerifyDatabase,
  isDatabaseConnected,
  isDatabaseOperational,
} from './config/database';
import {
  hasMongoUriPlaceholder,
  isFailClosedEnvironment,
  sanitizeConnectionError,
  validateEnvironment,
} from './config/env';
import { ensureDefaultDevAdmin } from './controllers/authController';

mongoose.set('strictQuery', true);

let connectionPromise: Promise<void> | null = null;
let isConnecting = false;

async function ensureServerlessDatabaseReady(): Promise<void> {
  if (isDatabaseOperational()) {
    return;
  }

  const envConfig = validateEnvironment();
  if (hasMongoUriPlaceholder(envConfig.mongoUri)) {
    if (envConfig.isFailClosed) {
      throw new Error('MONGODB_URI contains an unreplaced placeholder.');
    }
    await ensureDefaultDevAdmin().catch(() => undefined);
    return;
  }

  if (!connectionPromise || (!isConnecting && !isDatabaseConnected())) {
    isConnecting = true;
    connectionPromise = (async () => {
      try {
        await connectAndVerifyDatabase(envConfig.mongoUri, {
          serverSelectionTimeoutMS: 5000,
          maxPoolSize: 5,
          minPoolSize: 0,
        });
        await ensureDefaultDevAdmin().catch(() => undefined);
      } catch (err) {
        connectionPromise = null;
        throw err;
      } finally {
        isConnecting = false;
      }
    })();
  }

  await connectionPromise;
}

export default async function handler(req: Request, res: Response): Promise<void> {
  try {
    await ensureServerlessDatabaseReady();
  } catch (err) {
    const safeMsg = sanitizeConnectionError(err);
    if (isFailClosedEnvironment()) {
      console.error(`[Vercel Serverless] Database connection error: ${safeMsg}`);
    } else {
      console.warn(`[Vercel Serverless] Running without MongoDB: ${safeMsg}`);
    }
    // Let /health, /ready, and requireDatabaseReady handle fail-closed 503 responses gracefully
  }

  await new Promise<void>((resolve) => {
    if (res.writableEnded) {
      resolve();
      return;
    }

    const done = () => {
      res.off('finish', done);
      res.off('close', done);
      resolve();
    };

    res.on('finish', done);
    res.on('close', done);

    try {
      app(req, res, (err?: unknown) => {
        if (err) {
          console.error('[Vercel Serverless] Unhandled Express error:', sanitizeConnectionError(err));
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error: {
                  code: 'SERVER_ERROR',
                  message: 'An unexpected internal server error occurred.',
                },
              })
            );
          } else if (!res.writableEnded) {
            res.end();
          }
        }
        done();
      });
    } catch (err) {
      console.error('[Vercel Serverless] Express dispatch error:', sanitizeConnectionError(err));
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            error: {
              code: 'SERVER_ERROR',
              message: 'An unexpected internal server error occurred.',
            },
          })
        );
      }
      done();
    }
  });
}
