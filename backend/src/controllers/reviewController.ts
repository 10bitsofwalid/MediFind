// backend/src/controllers/reviewController.ts
import { Request, Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { reviewService } from '../services/reviewService';
import { publishRealtimeEvent } from '../realtime/realtimeService';
import { Pharmacy } from '../models/Pharmacy';
import { isDatabaseConnected } from '../config/database';
import { getAllInMemoryPharmacies } from '../services/pharmacyService';

async function resolveOwnerIdForPharmacy(pharmacyId: string): Promise<string | null> {
  if (!pharmacyId) return null;
  if (isDatabaseConnected()) {
    try {
      const ph = await Pharmacy.findById(pharmacyId).select('ownerId').lean();
      if (ph && (ph as any).ownerId) return String((ph as any).ownerId);
    } catch {
      // ignore lookup errors
    }
  }
  const mem = getAllInMemoryPharmacies().find(
    (p: any) => String(p._id || p.id) === String(pharmacyId)
  );
  return mem?.ownerId ? String(mem.ownerId) : null;
}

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
    const ownerId = await resolveOwnerIdForPharmacy(String(review.pharmacyId));
    publishRealtimeEvent({
      event: 'review.updated',
      resourceId: review.id,
      resourceType: 'review',
      data: {
        reviewId: review.id,
        pharmacyId: review.pharmacyId,
        rating: review.rating,
        action: 'created',
      },
      target: {
        roles: ['ADMIN'],
        userIds: ownerId ? [ownerId] : [],
        pharmacyIds: [String(review.pharmacyId)],
        publicVerifiedCustomerSignal: true,
      },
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
    const deletedPharmacyId = await reviewService.deleteReview(customerId, String(id));
    const ownerId = deletedPharmacyId ? await resolveOwnerIdForPharmacy(deletedPharmacyId) : null;
    publishRealtimeEvent({
      event: 'review.updated',
      resourceId: String(id),
      resourceType: 'review',
      data: {
        reviewId: String(id),
        ...(deletedPharmacyId ? { pharmacyId: deletedPharmacyId } : {}),
        action: 'deleted',
      },
      target: {
        roles: ['ADMIN'],
        ...(ownerId ? { userIds: [ownerId] } : {}),
        ...(deletedPharmacyId ? { pharmacyIds: [deletedPharmacyId] } : {}),
        publicVerifiedCustomerSignal: true,
      },
    });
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
