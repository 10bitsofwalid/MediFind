// backend/src/controllers/reviewController.ts
import { Request, Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { reviewService } from '../services/reviewService';

export const getPharmacyReviews = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const rawId = req.params.pharmacyId;
    const pharmacyId = Array.isArray(rawId) ? rawId[0] : rawId;
    const data = await reviewService.getPharmacyReviews(String(pharmacyId));
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createPharmacyReview = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const customerId = req.user?.userId;
    const customerName = req.user?.name || req.user?.email || 'Verified Customer';
    const { pharmacyId, rating, comment } = req.body || {};
    const review = await reviewService.createReview(customerId, customerName, {
      pharmacyId,
      rating,
      comment,
    });
    res.status(201).json({ success: true, data: review });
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

export const deletePharmacyReview = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const customerId = req.user?.userId;
    const rawId = req.params.id;
    const id = Array.isArray(rawId) ? rawId[0] : rawId;
    await reviewService.deleteReview(customerId, String(id));
    res.status(200).json({ success: true, message: 'Review deleted.' });
  } catch (err: any) {
    if (err?.status) {
      res.status(err.status).json({
        success: false,
        error: { code: 'NOT_FOUND', message: err.message },
      });
      return;
    }
    next(err);
  }
};
