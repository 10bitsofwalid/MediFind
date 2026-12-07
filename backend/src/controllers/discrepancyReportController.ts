// backend/src/controllers/discrepancyReportController.ts
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { discrepancyReportService } from '../services/discrepancyReportService';

export const createDiscrepancyReport = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const customerId = req.user?.userId;
    const report = await discrepancyReportService.createReport(customerId, req.body || {});
    res.status(201).json({ success: true, data: report });
  } catch (err: any) {
    if (err?.status) {
      res.status(err.status).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: err.message },
      });
      return;
    }
    next(err);
  }
};

export const getMyDiscrepancyReports = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const customerId = req.user?.userId;
    const reports = await discrepancyReportService.getMyReports(customerId);
    res.status(200).json({ success: true, count: reports.length, data: reports });
  } catch (err) {
    next(err);
  }
};
