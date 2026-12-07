// backend/src/routes/discrepancyReportRoutes.ts
import { Router } from 'express';
import {
  createDiscrepancyReport,
  getMyDiscrepancyReports,
} from '../controllers/discrepancyReportController';
import { requireAuth, AuthRequest } from '../middleware/auth';

export const discrepancyReportRouter = Router();

discrepancyReportRouter.use((req, res, next) => requireAuth(req as AuthRequest, res, next));

discrepancyReportRouter.post('/', (req, res, next) => createDiscrepancyReport(req as AuthRequest, res, next));
discrepancyReportRouter.get('/me', (req, res, next) => getMyDiscrepancyReports(req as AuthRequest, res, next));
