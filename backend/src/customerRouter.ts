// backend/src/customerRouter.ts
import mongoose from 'mongoose';
import express, { Application, Router, Request, Response, NextFunction } from 'express';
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
import { getQualityThresholds } from './services/systemSettingService';

export const customerV1Router = Router();

customerV1Router.get('/config/thresholds', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const thresholds = await getQualityThresholds();
    res.status(200).json({ success: true, data: thresholds });
  } catch (err) {
    next(err);
  }
});

customerV1Router.use('/auth', authRateLimiter, authRouter);
customerV1Router.use('/users', authRateLimiter, userRouter);
customerV1Router.use('/medicines', publicDiscoveryRateLimiter, medicineRouter);
customerV1Router.use('/availability', publicDiscoveryRateLimiter, availabilityRouter);
customerV1Router.use('/reservations', apiWriteRateLimiter, reservationRouter);
customerV1Router.use('/subscriptions', apiWriteRateLimiter, alertSubscriptionRouter);
customerV1Router.use('/saved-medicines', apiWriteRateLimiter, savedMedicineRouter);
customerV1Router.use('/search-history', apiWriteRateLimiter, searchHistoryRouter);
customerV1Router.use('/reports', apiWriteRateLimiter, discrepancyReportRouter);
customerV1Router.use('/reviews', publicDiscoveryRateLimiter, reviewRouter);
customerV1Router.post('/stock-reports', apiWriteRateLimiter, submitStockReportHandler);

export const customerApp: Application = express();
customerApp.disable('x-powered-by');
customerApp.set('trust proxy', 1);

customerApp.use(helmet());
customerApp.use(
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
customerApp.use(express.json({ limit: '1mb' }));
customerApp.use(express.urlencoded({ extended: true, limit: '1mb' }));

customerApp.get('/health', (_req: Request, res: Response) => {
  res.status(200).json(
    getLivenessPayload('MediFind Customer & Identity API', {
      preserveOkStatusInNonFailClosed: true,
    })
  );
});

customerApp.get('/ready', async (_req: Request, res: Response) => {
  const result = await getReadinessResult();
  res.status(result.httpStatus).json(result.payload);
});

customerApp.use(requireDatabaseReady);
customerApp.use('/api/v1', customerV1Router);

customerApp.use((_req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: 'The requested resource does not exist.',
    },
  });
});

customerApp.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof mongoose.Error.ValidationError) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: err.message || 'Validation failed.',
      },
    });
    return;
  }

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
