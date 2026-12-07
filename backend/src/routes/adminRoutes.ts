// backend/src/routes/adminRoutes.ts
import { Router } from 'express';
import { requireAuth, requireAdminRole } from '../middleware/authMiddleware';
import {
  getQualityThresholdsHandler,
  updateQualityThresholdsHandler,
  listPharmacyApplicationsHandler,
  approvePharmacyApplicationHandler,
  rejectPharmacyApplicationHandler,
  suspendPharmacyHandler,
  reactivatePharmacyHandler,
  updatePharmacyStatusHandler,
} from '../controllers/adminController';

const adminRouter = Router();

// Every /admin/* endpoint enforces server-side authentication + ADMIN role authorization
adminRouter.use(requireAuth, requireAdminRole);

// Pharmacy Verification & Audit
adminRouter.get('/pharmacy-applications', listPharmacyApplicationsHandler);
adminRouter.post('/pharmacy-applications/:applicationId/approve', approvePharmacyApplicationHandler);
adminRouter.post('/pharmacy-applications/:applicationId/reject', rejectPharmacyApplicationHandler);
adminRouter.post('/pharmacies/:pharmacyId/suspend', suspendPharmacyHandler);
adminRouter.post('/pharmacies/:pharmacyId/reactivate', reactivatePharmacyHandler);
adminRouter.patch('/pharmacies/:id/status', updatePharmacyStatusHandler);

// Settings / Quality Thresholds
adminRouter.get('/settings/quality-thresholds', getQualityThresholdsHandler);
adminRouter.patch('/settings/quality-thresholds', updateQualityThresholdsHandler);

export default adminRouter;
