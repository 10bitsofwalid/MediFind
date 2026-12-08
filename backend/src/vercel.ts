// backend/src/vercel.ts
import type { Request, Response } from 'express';
import app from './server';
import { isFailClosedEnvironment, sanitizeConnectionError } from './config/env';
import { ensureServerlessDatabaseReady } from './config/serverlessDb';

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
