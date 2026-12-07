// backend/src/routes/reviewRoutes.ts
import { Router } from 'express';
import {
  getPharmacyReviews,
  createPharmacyReview,
  deletePharmacyReview,
} from '../controllers/reviewController';
import { requireAuth, AuthRequest } from '../middleware/auth';

export const reviewRouter = Router();

reviewRouter.get('/pharmacy/:pharmacyId', getPharmacyReviews);
reviewRouter.post('/', (req, res, next) => requireAuth(req as AuthRequest, res, () => createPharmacyReview(req as AuthRequest, res, next)));
reviewRouter.delete('/:id', (req, res, next) => requireAuth(req as AuthRequest, res, () => deletePharmacyReview(req as AuthRequest, res, next)));
