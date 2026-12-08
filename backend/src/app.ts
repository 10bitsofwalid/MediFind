// backend/src/app.ts
import express, { Application, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import {
  getCorsOrigins,
  isFailClosedEnvironment,
  sanitizeConnectionError,
} from './config/env';
import {
  getLivenessPayload,
  getReadinessResult,
  isDatabaseUnavailableError,
  requireDatabaseReady,
  resetDatabaseReadiness,
} from './config/database';

import { authRouter } from './routes/authRoutes';
import { userRouter } from './routes/userRoutes';
import { medicineRouter } from './routes/medicineRoutes';
import { availabilityRouter } from './routes/availabilityRoutes';
import { reservationRouter } from './routes/reservationRoutes';
import { alertSubscriptionRouter } from './routes/alertSubscriptionRoutes';
import { submitStockReportHandler } from './controllers/stockReportController';
import {
  authRateLimiter,
  publicDiscoveryRateLimiter,
  apiWriteRateLimiter,
} from './middleware/rateLimit';
import { savedMedicineRouter } from './routes/savedMedicineRoutes';
import { searchHistoryRouter } from './routes/searchHistoryRoutes';
import { discrepancyReportRouter } from './routes/discrepancyReportRoutes';
import { reviewRouter } from './routes/reviewRoutes';

export const app: Application = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Security and utility middleware
app.use(helmet());
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      const allowed = getCorsOrigins();
      callback(null, allowed.includes(origin));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Liveness & Readiness endpoints (must remain accessible even when database is unavailable)
app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json(
    getLivenessPayload('MediFind Customer & Identity API', {
      preserveOkStatusInNonFailClosed: true,
    })
  );
});

app.get('/ready', async (_req: Request, res: Response) => {
  const result = await getReadinessResult();
  res.status(result.httpStatus).json(result.payload);
});

// Fail-closed database guard for all database-dependent /api/v1 routes in staging/production
app.use(requireDatabaseReady);

// API Routes
app.use('/api/v1/auth', authRateLimiter, authRouter);
app.use('/api/v1/users', authRateLimiter, userRouter);
app.use('/api/v1/medicines', publicDiscoveryRateLimiter, medicineRouter);
app.use('/api/v1/availability', publicDiscoveryRateLimiter, availabilityRouter);
app.use('/api/v1/reservations', apiWriteRateLimiter, reservationRouter);
app.use('/api/v1/subscriptions', apiWriteRateLimiter, alertSubscriptionRouter);
app.use('/api/v1/saved-medicines', apiWriteRateLimiter, savedMedicineRouter);
app.use('/api/v1/search-history', apiWriteRateLimiter, searchHistoryRouter);
app.use('/api/v1/reports', apiWriteRateLimiter, discrepancyReportRouter);
app.use('/api/v1/reviews', publicDiscoveryRateLimiter, reviewRouter);
app.post('/api/v1/stock-reports', apiWriteRateLimiter, submitStockReportHandler);

// Standard 404 handler
app.use((_req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: 'The requested resource does not exist.',
    },
  });
});

// Global error envelope handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (isDatabaseUnavailableError(err)) {
    resetDatabaseReadiness();
    res.status(503).json({
      success: false,
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'Database temporarily unavailable. Please try again shortly.',
      },
    });
    return;
  }

  console.error('[API Error]:', sanitizeConnectionError(err));
  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: isFailClosedEnvironment()
        ? 'An unexpected error occurred.'
        : sanitizeConnectionError(err),
    },
  });
});
