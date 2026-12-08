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
  listAdminMedicinesHandler,
  createAdminMedicineHandler,
  updateAdminMedicineHandler,
  toggleAdminMedicineActiveHandler,
  listAdminReportsHandler,
  resolveAdminReportHandler,
  listAdminAuditLogsHandler,
  getAdminOverviewHandler,
  listAdminReservationsHandler,
  listAdminPrivacyRequestsHandler,
  reviewAdminPrivacyRequestHandler,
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

// Medicine Catalogue Management (soft deactivation only)
adminRouter.get('/medicines', listAdminMedicinesHandler);
adminRouter.post('/medicines', createAdminMedicineHandler);
adminRouter.patch('/medicines/:id', updateAdminMedicineHandler);
adminRouter.post('/medicines/:id/activate', toggleAdminMedicineActiveHandler(true));
adminRouter.patch('/medicines/:id/activate', toggleAdminMedicineActiveHandler(true));
adminRouter.post('/medicines/:id/deactivate', toggleAdminMedicineActiveHandler(false));
adminRouter.patch('/medicines/:id/deactivate', toggleAdminMedicineActiveHandler(false));

// Settings / Quality Thresholds
adminRouter.get('/settings', getQualityThresholdsHandler);
adminRouter.patch('/settings', updateQualityThresholdsHandler);
adminRouter.get('/settings/quality-thresholds', getQualityThresholdsHandler);
adminRouter.patch('/settings/quality-thresholds', updateQualityThresholdsHandler);

// Availability Reports Moderation
adminRouter.get('/reports', listAdminReportsHandler);
adminRouter.post('/reports/:id/resolve', resolveAdminReportHandler);
adminRouter.patch('/reports/:id/resolve', resolveAdminReportHandler);

// Platform Overview & Data Exports
adminRouter.get('/overview', getAdminOverviewHandler);
adminRouter.get('/reservations', listAdminReservationsHandler);

// Privacy Requests Moderation
adminRouter.get('/privacy-requests', listAdminPrivacyRequestsHandler);
adminRouter.patch('/privacy-requests/:id', reviewAdminPrivacyRequestHandler);

// Append-only Audit Log
adminRouter.get('/audit', listAdminAuditLogsHandler);
adminRouter.get('/audit-logs', listAdminAuditLogsHandler);

export default adminRouter;
