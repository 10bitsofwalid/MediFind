// backend/src/controllers/searchHistoryController.ts
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { searchHistoryService } from '../services/searchHistoryService';

export const getSearchHistory = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const customerId = req.user?.userId;
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 20;
    const items = await searchHistoryService.getHistory(customerId, limit);
    res.status(200).json({ success: true, count: items.length, data: items });
  } catch (err) {
    next(err);
  }
};

export const recordSearchHistory = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const customerId = req.user?.userId;
    const { query, area, medicineId } = req.body || {};
    const entry = await searchHistoryService.recordSearch(customerId, {
      query,
      area,
      medicineId,
    });
    res.status(201).json({ success: true, data: entry });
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

export const deleteSearchHistoryEntry = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const customerId = req.user?.userId;
    const rawId = req.params.id;
    const id = Array.isArray(rawId) ? rawId[0] : rawId;
    await searchHistoryService.deleteEntry(customerId, id);
    res.status(200).json({ success: true, message: 'Search history item deleted.' });
  } catch (err) {
    next(err);
  }
};

export const clearSearchHistory = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const customerId = req.user?.userId;
    await searchHistoryService.clearHistory(customerId);
    res.status(200).json({ success: true, message: 'Search history cleared.' });
  } catch (err) {
    next(err);
  }
};
