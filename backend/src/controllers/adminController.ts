// backend/src/controllers/adminController.ts
import { Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import {
  getQualityThresholds,
  setQualityThresholds,
} from '../services/systemSettingService';
import {
  findAllApplications,
  adminSetApplicationStatus,
} from '../services/pharmacyApplicationService';
import {
  seedPharmacy,
  syncPharmacyVerificationStatus,
  getAllInMemoryPharmacies,
} from '../services/pharmacyService';
import { recordAuditEvent, listAuditEvents } from '../services/auditService';
import { medicineService } from '../services/medicineService';
import { discrepancyReportService } from '../services/discrepancyReportService';
import {
  listAllPrivacyRequests,
  reviewPrivacyRequest,
} from '../services/privacyRequestService';
import { User } from '../models/User';
import { Pharmacy } from '../models/Pharmacy';
import { PharmacyApplication } from '../models/PharmacyApplication';
import { Reservation } from '../models/Reservation';
import { SearchHistory } from '../models/SearchHistory';
import { isDatabaseConnected } from '../config/database';
import {
  parsePaginationParams,
  sanitizeQueryString,
  validatePharmacyStatusDecision,
  validateMedicineCreatePayload,
  validateMedicineUpdatePayload,
  validateReportResolutionPayload,
  validatePlatformSettingsPayload,
} from '../validators/adminValidators';
import { wrapEnvelope, formatApplicationResponse } from '../utils/responseEnvelope';
import type { VerificationStatus } from '../types/pharmacy';
import { publishRealtimeEvent } from '../realtime/realtimeService';
import { getInMemoryUsersCount } from './authController';
import { getAllInMemoryReservations } from '../services/reservationService';

function getActorInfo(req: Request): { actor: string; actorId: string | null; actorRole: string } {
  const actorId = req.user?.userId ? String(req.user.userId) : null;
  const actor = req.user?.name || req.user?.email || actorId || 'Administrator';
  const actorRole = req.user?.role || 'ADMIN';
  return { actor, actorId, actorRole };
}

async function applyPharmacyDecision(
  req: Request,
  targetId: string,
  status: VerificationStatus,
  reason?: string
) {
  const { actor, actorId, actorRole } = getActorInfo(req);
  const now = new Date();

  let nextStep = 'Pharmacy listing is verified and eligible for public medicine availability reporting.';
  let defaultReason = reason;
  let auditAction: string = 'VERIFY_PHARMACY';
  let actionVerb = 'Verified';

  if (status === 'rejected') {
    nextStep = 'Update the flagged license or business details and resubmit your onboarding application.';
    auditAction = 'REJECT_PHARMACY';
    actionVerb = 'Rejected';
  } else if (status === 'suspended') {
    nextStep = 'Contact MediFind Compliance with your Drug License number to initiate a compliance review.';
    auditAction = 'SUSPEND_PHARMACY';
    actionVerb = 'Suspended';
  } else if (status === 'pending') {
    nextStep = 'Application returned to pending verification queue.';
    auditAction = 'UPDATE_PHARMACY_STATUS';
    actionVerb = 'Returned to pending';
  } else {
    defaultReason = reason || 'Licence and premise details verified by platform administrator.';
  }

  const updatedApp = await adminSetApplicationStatus(
    targetId,
    status,
    defaultReason,
    nextStep,
    actorId
  );

  const pharmacyName = updatedApp?.data?.name || `Pharmacy ${targetId}`;
  let pharmacyIdStr = updatedApp?.pharmacyId ? String(updatedApp.pharmacyId) : String(updatedApp._id);

  if (status === 'verified' && updatedApp?.data) {
    const seededPharmacy = await seedPharmacy({
      _id: pharmacyIdStr,
      ownerId: String(updatedApp.ownerId),
      name: updatedApp.data.name,
      ownerName: updatedApp.data.ownerName,
      phone: updatedApp.data.phone,
      email: updatedApp.data.email,
      streetAddress: updatedApp.data.streetAddress,
      city: updatedApp.data.city,
      area: updatedApp.data.area,
      postalCode: updatedApp.data.postalCode,
      formattedAddress: updatedApp.data.formattedAddress,
      licenseNo: updatedApp.data.licenseNo,
      issuingAuthority: updatedApp.data.issuingAuthority,
      licenseExpiryDate: updatedApp.data.licenseExpiryDate,
      licenseType: updatedApp.data.licenseType,
      latitude: updatedApp.data.latitude,
      longitude: updatedApp.data.longitude,
      location: updatedApp.data.location,
      openingHours: updatedApp.data.openingHours,
      structuredHours: updatedApp.data.structuredHours,
      status: 'verified',
      verificationReason: defaultReason,
      decisionReason: defaultReason,
      nextStep,
      verifiedBy: actorId,
      verifiedAt: now,
      isSynthetic: Boolean((updatedApp as any).isSynthetic || (updatedApp as any).isDemoData),
      isDemoData: Boolean((updatedApp as any).isDemoData || (updatedApp as any).isSynthetic),
      demoSeedBatchId: (updatedApp as any).demoSeedBatchId ?? null,
      seedVersion: (updatedApp as any).seedVersion ?? null,
    } as any);
    if (seededPharmacy?._id) {
      pharmacyIdStr = String(seededPharmacy._id);
    }
    if (updatedApp) {
      updatedApp.pharmacyId = pharmacyIdStr as any;
      if (isDatabaseConnected() && typeof updatedApp.save === 'function') {
        await PharmacyApplication.updateOne(
          { _id: updatedApp._id },
          { $set: { pharmacyId: pharmacyIdStr } }
        ).catch(() => undefined);
      }
      if (isDatabaseConnected() && updatedApp.ownerId && Types.ObjectId.isValid(String(updatedApp.ownerId))) {
        await User.updateOne(
          { _id: String(updatedApp.ownerId) },
          { $set: { pharmacyId: pharmacyIdStr } }
        ).catch(() => undefined);
      }
    }
  } else {
    await syncPharmacyVerificationStatus({
      pharmacyId: pharmacyIdStr,
      ownerId: updatedApp?.ownerId ? String(updatedApp.ownerId) : null,
      status,
      reason: defaultReason,
      nextStep,
      verifiedBy: status === 'verified' ? actorId : undefined,
      verifiedAt: status === 'verified' ? now : undefined,
    });
  }

  await recordAuditEvent({
    actor,
    actorId,
    actorRole,
    action: auditAction,
    actionLabel: `${actionVerb} ${pharmacyName}`,
    target: pharmacyName,
    targetId: pharmacyIdStr,
    targetType: 'pharmacy',
    reason: defaultReason,
    outcome: `Status changed to ${status}`,
  });

  const ownerIdStr = updatedApp?.ownerId ? String(updatedApp.ownerId) : '';
  publishRealtimeEvent({
    event: 'pharmacy_application.status_changed',
    resourceId: String(updatedApp._id),
    resourceType: 'pharmacy_application',
    data: {
      applicationId: String(updatedApp._id),
      pharmacyId: pharmacyIdStr,
      pharmacyName,
      status,
      reason: defaultReason,
      nextStep,
      reviewedAt: updatedApp.reviewedAt ? new Date(updatedApp.reviewedAt).toISOString() : now.toISOString(),
    },
    target: {
      roles: ['ADMIN'],
      userIds: ownerIdStr ? [ownerIdStr] : [],
      pharmacyIds: [pharmacyIdStr],
    },
  });

  if (status === 'verified' || status === 'suspended') {
    publishRealtimeEvent({
      event: 'pharmacy.status_changed',
      resourceId: pharmacyIdStr,
      resourceType: 'pharmacy',
      data: {
        pharmacyId: pharmacyIdStr,
        pharmacyName,
        status,
      },
      target: {
        roles: ['ADMIN'],
        userIds: ownerIdStr ? [ownerIdStr] : [],
        pharmacyIds: [pharmacyIdStr],
        publicVerifiedCustomerSignal: true,
      },
    });
  }

  return updatedApp;
}

/**
 * Handles GET /admin/settings/quality-thresholds
 * Reads configured stale threshold hours and unverified discrepancy report threshold.
 */
export async function getQualityThresholdsHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const thresholds = await getQualityThresholds();
    res.status(200).json(wrapEnvelope(thresholds));
  } catch (err) {
    next(err);
  }
}

/**
 * Handles PATCH /admin/settings/quality-thresholds
 * Updates configured stale threshold hours and unverified report threshold in coordination with Developer 3.
 */
export async function updateQualityThresholdsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const validated = validatePlatformSettingsPayload(req.body);
    const { actor, actorId, actorRole } = getActorInfo(req);
    const updated = await setQualityThresholds(validated, actor);

    await recordAuditEvent({
      actor,
      actorId,
      actorRole,
      action: 'UPDATE_THRESHOLDS',
      actionLabel: 'Updated platform thresholds',
      target: 'Platform Thresholds',
      targetType: 'setting',
      outcome: `Stale: ${updated.staleThresholdHours}h, Reports: ${updated.unverifiedReportThreshold}, Radius: ${updated.alertRadiusKm}km, Hold: ${updated.reservationHoldHours}h`,
    });

    publishRealtimeEvent({
      event: 'settings.updated',
      resourceId: 'quality_thresholds',
      resourceType: 'setting',
      data: {
        staleThresholdHours: updated.staleThresholdHours,
        unverifiedReportThreshold: updated.unverifiedReportThreshold,
        alertRadiusKm: updated.alertRadiusKm,
        reservationHoldHours: updated.reservationHoldHours,
        updatedAt: updated.updatedAt,
      },
      target: {
        roles: ['ADMIN', 'PHARMACY'],
        publicVerifiedCustomerSignal: true,
      },
    });

    res.status(200).json(wrapEnvelope(updated));
  } catch (err) {
    next(err);
  }
}

/**
 * Handles GET /admin/pharmacy-applications
 * Lists pharmacy applications for administrator verification queue with filtering & pagination.
 */
export async function listPharmacyApplicationsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const status = sanitizeQueryString(req.query.status, 32);
    const search = sanitizeQueryString(req.query.search, 100);
    const { page, limit } = parsePaginationParams(req.query as Record<string, unknown>, 50);

    const allFiltered = await findAllApplications({ status, search });
    const total = allFiltered.length;
    const start = (page - 1) * limit;
    const paged = allFiltered.slice(start, start + limit);
    const formatted = paged.map((app) => formatApplicationResponse(app, false));

    res.status(200).json({
      data: formatted,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Handles POST /admin/pharmacy-applications/:applicationId/approve
 */
export async function approvePharmacyApplicationHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawId = req.params.applicationId;
    const applicationId = Array.isArray(rawId) ? rawId[0] : rawId;
    const decision = validatePharmacyStatusDecision(req.body, 'verified');
    const updatedApp = await applyPharmacyDecision(req, String(applicationId), 'verified', decision.reason);
    res.status(200).json(formatApplicationResponse(updatedApp, true));
  } catch (err) {
    next(err);
  }
}

/**
 * Handles POST /admin/pharmacy-applications/:applicationId/reject
 */
export async function rejectPharmacyApplicationHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawId = req.params.applicationId;
    const applicationId = Array.isArray(rawId) ? rawId[0] : rawId;
    const decision = validatePharmacyStatusDecision(req.body, 'rejected');
    const updatedApp = await applyPharmacyDecision(req, String(applicationId), 'rejected', decision.reason);
    res.status(200).json(formatApplicationResponse(updatedApp, true));
  } catch (err) {
    next(err);
  }
}

/**
 * Handles POST /admin/pharmacies/:pharmacyId/suspend
 */
export async function suspendPharmacyHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawId = req.params.pharmacyId;
    const pharmacyId = Array.isArray(rawId) ? rawId[0] : rawId;
    const decision = validatePharmacyStatusDecision(req.body, 'suspended');
    const updated = await applyPharmacyDecision(req, String(pharmacyId), 'suspended', decision.reason);
    res.status(200).json(formatApplicationResponse(updated, true));
  } catch (err) {
    next(err);
  }
}

/**
 * Handles POST /admin/pharmacies/:pharmacyId/reactivate
 */
export async function reactivatePharmacyHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawId = req.params.pharmacyId;
    const pharmacyId = Array.isArray(rawId) ? rawId[0] : rawId;
    const decision = validatePharmacyStatusDecision(
      { reason: req.body?.reason || 'Reinstated by administrator.' },
      'verified'
    );
    const updated = await applyPharmacyDecision(req, String(pharmacyId), 'verified', decision.reason);
    res.status(200).json(formatApplicationResponse(updated, true));
  } catch (err) {
    next(err);
  }
}

/**
 * Handles PATCH /admin/pharmacies/:id/status
 * Unified status transition endpoint supporting approve/verified, reject/rejected, suspend/suspended, reactivate/pending.
 */
export async function updatePharmacyStatusHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawId = req.params.id;
    const targetId = Array.isArray(rawId) ? rawId[0] : rawId;
    const decision = validatePharmacyStatusDecision(req.body);
    const updated = await applyPharmacyDecision(req, String(targetId), decision.status, decision.reason);
    res.status(200).json(formatApplicationResponse(updated, true));
  } catch (err) {
    next(err);
  }
}

/**
 * Handles GET /admin/medicines
 */
export async function listAdminMedicinesHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const query = sanitizeQueryString(req.query.query || req.query.search, 100);
    const active = sanitizeQueryString(req.query.active, 10);
    const source = sanitizeQueryString(req.query.source, 50);
    const { page, limit } = parsePaginationParams(req.query as Record<string, unknown>, 50);

    const result = await medicineService.listAdminMedicines({ query, active, source, page, limit });
    res.status(200).json({
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Handles POST /admin/medicines
 */
export async function createAdminMedicineHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const payload = validateMedicineCreatePayload(req.body);
    const created = await medicineService.createAdminMedicine(payload);
    const { actor, actorId, actorRole } = getActorInfo(req);

    await recordAuditEvent({
      actor,
      actorId,
      actorRole,
      action: 'CREATE_MEDICINE',
      actionLabel: `Added medicine ${created.name}`,
      target: `${created.name} (${created.strength})`,
      targetId: created.id,
      targetType: 'medicine',
      outcome: created.active ? 'Active in curated catalogue' : 'Created as inactive',
    });

    publishRealtimeEvent({
      event: 'medicine.updated',
      resourceId: created.id,
      resourceType: 'medicine',
      data: {
        medicineId: created.id,
        medicineName: created.name,
        active: created.active,
        changeType: 'created',
      },
      target: {
        roles: ['ADMIN', 'PHARMACY'],
        publicVerifiedCustomerSignal: true,
      },
    });

    res.status(201).json(wrapEnvelope(created));
  } catch (err) {
    next(err);
  }
}

/**
 * Handles PATCH /admin/medicines/:id
 */
export async function updateAdminMedicineHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawId = req.params.id;
    const medicineId = Array.isArray(rawId) ? rawId[0] : rawId;
    const payload = validateMedicineUpdatePayload(req.body);
    const updated = await medicineService.updateAdminMedicine(String(medicineId), payload);
    const { actor, actorId, actorRole } = getActorInfo(req);

    await recordAuditEvent({
      actor,
      actorId,
      actorRole,
      action: 'UPDATE_MEDICINE',
      actionLabel: `Updated medicine ${updated.name}`,
      target: `${updated.name} (${updated.strength})`,
      targetId: updated.id,
      targetType: 'medicine',
      outcome: 'Catalogue metadata updated',
    });

    publishRealtimeEvent({
      event: 'medicine.updated',
      resourceId: updated.id,
      resourceType: 'medicine',
      data: {
        medicineId: updated.id,
        medicineName: updated.name,
        active: updated.active,
        changeType: 'updated',
      },
      target: {
        roles: ['ADMIN', 'PHARMACY'],
        publicVerifiedCustomerSignal: true,
      },
    });

    res.status(200).json(wrapEnvelope(updated));
  } catch (err) {
    next(err);
  }
}

/**
 * Handles POST/PATCH /admin/medicines/:id/activate and /deactivate
 */
export function toggleAdminMedicineActiveHandler(
  active: boolean
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawId = req.params.id;
      const medicineId = Array.isArray(rawId) ? rawId[0] : rawId;
      const updated = await medicineService.setAdminMedicineActiveState(String(medicineId), active);
      const { actor, actorId, actorRole } = getActorInfo(req);

      await recordAuditEvent({
        actor,
        actorId,
        actorRole,
        action: active ? 'ACTIVATE_MEDICINE' : 'DEACTIVATE_MEDICINE',
        actionLabel: `${active ? 'Activated' : 'Deactivated'} medicine ${updated.name}`,
        target: updated.name,
        targetId: updated.id,
        targetType: 'medicine',
        outcome: active ? 'Included in customer search' : 'Excluded from customer search',
      });

      publishRealtimeEvent({
        event: 'medicine.updated',
        resourceId: updated.id,
        resourceType: 'medicine',
        data: {
          medicineId: updated.id,
          medicineName: updated.name,
          active: updated.active,
          changeType: active ? 'activated' : 'deactivated',
        },
        target: {
          roles: ['ADMIN', 'PHARMACY'],
          publicVerifiedCustomerSignal: true,
        },
      });

      res.status(200).json(wrapEnvelope(updated));
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Handles GET /admin/reports
 */
export async function listAdminReportsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const status = sanitizeQueryString(req.query.status, 32);
    const issueType = sanitizeQueryString(req.query.issueType, 40);
    const pharmacyId = sanitizeQueryString(req.query.pharmacyId, 64);
    const search = sanitizeQueryString(req.query.search, 100);
    const { page, limit } = parsePaginationParams(req.query as Record<string, unknown>, 50);

    const result = await discrepancyReportService.listAdminReports({
      status,
      issueType,
      pharmacyId,
      search,
      page,
      limit,
    });

    res.status(200).json({
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Handles POST/PATCH /admin/reports/:id/resolve
 */
export async function resolveAdminReportHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawId = req.params.id;
    const reportId = Array.isArray(rawId) ? rawId[0] : rawId;
    const validated = validateReportResolutionPayload(req.body);
    const { actor, actorId, actorRole } = getActorInfo(req);

    const updated = await discrepancyReportService.resolveAdminReport(String(reportId), {
      ...validated,
      resolvedBy: actor,
    });

    await recordAuditEvent({
      actor,
      actorId,
      actorRole,
      action: validated.status === 'resolved' ? 'RESOLVE_REPORT' : 'ACKNOWLEDGE_REPORT',
      actionLabel: `${validated.status === 'resolved' ? 'Resolved' : 'Reviewed'} availability report`,
      target: `${updated.pharmacyName} · ${updated.medicineName}`,
      targetId: updated.id,
      targetType: 'report',
      reason: validated.reason,
      outcome: validated.outcome,
    });

    publishRealtimeEvent({
      event: 'stock_report.updated',
      resourceId: updated.id,
      resourceType: 'stock_report',
      data: {
        reportId: updated.id,
        pharmacyId: updated.pharmacyId,
        pharmacyName: updated.pharmacyName,
        medicineId: updated.medicineId,
        medicineName: updated.medicineName,
        status: updated.status,
      },
      target: {
        roles: ['ADMIN'],
        pharmacyIds: [String(updated.pharmacyId)],
        userIds: updated.customerId ? [String(updated.customerId)] : [],
      },
    });
    publishRealtimeEvent({
      event: 'inventory.updated',
      resourceId: `${String(updated.pharmacyId)}:${String(updated.medicineId)}`,
      resourceType: 'inventory',
      data: {
        pharmacyId: updated.pharmacyId,
        medicineId: updated.medicineId,
        medicineName: updated.medicineName,
        updatedAt: new Date().toISOString(),
      },
      target: {
        roles: ['ADMIN'],
        pharmacyIds: [String(updated.pharmacyId)],
        publicVerifiedCustomerSignal: true,
      },
    });

    res.status(200).json(wrapEnvelope(updated));
  } catch (err) {
    next(err);
  }
}

/**
 * Handles GET /admin/audit and GET /admin/audit-logs
 */
export async function listAdminAuditLogsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const action = sanitizeQueryString(req.query.action, 64);
    const actor = sanitizeQueryString(req.query.actor, 100);
    const targetType = sanitizeQueryString(req.query.targetType, 32);
    const search = sanitizeQueryString(req.query.search, 100);
    const { page, limit } = parsePaginationParams(req.query as Record<string, unknown>, 50);

    const result = await listAuditEvents({
      action,
      actor,
      targetType,
      search,
      page,
      limit,
    });

    res.status(200).json({
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Handles GET /admin/overview
 * Returns real-time platform statistics across users, pharmacies, searches, and reservations.
 */
export async function getAdminOverviewHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const soonThreshold = new Date(now.getTime() + 60 * 60 * 1000);

    if (isDatabaseConnected()) {
      const [
        usersTotal,
        usersWeeklyDelta,
        verifiedPharmacies,
        pendingPharmacies,
        searchesToday,
        activeReservations,
        expiringReservationsSoon,
      ] = await Promise.all([
        User.countDocuments({ status: { $ne: 'disabled' } }),
        User.countDocuments({ createdAt: { $gte: weekAgo }, status: { $ne: 'disabled' } }),
        Pharmacy.countDocuments({ $or: [{ status: 'verified' }, { verificationStatus: 'Verified' }] }),
        PharmacyApplication.countDocuments({ status: 'pending' }),
        SearchHistory.countDocuments({ searchedAt: { $gte: startOfToday } }),
        Reservation.countDocuments({ status: 'active', expiresAt: { $gt: now } }),
        Reservation.countDocuments({ status: 'active', expiresAt: { $gt: now, $lte: soonThreshold } }),
      ]);

      res.status(200).json(
        wrapEnvelope({
          usersTotal,
          usersWeeklyDelta,
          verifiedPharmacies,
          pendingPharmacies,
          searchesToday,
          peakSearchTime: null,
          activeReservations,
          expiringReservationsSoon,
          isDemoMetrics: false,
        })
      );
      return;
    }

    const apps = await findAllApplications();
    const verifiedFromApps = apps.filter((a) => a.status === 'verified').length;
    const verifiedFromStore = getAllInMemoryPharmacies().filter(
      (p) => p.status === 'verified' || p.verificationStatus === 'Verified'
    ).length;
    const pendingPharmacies = apps.filter((a) => a.status === 'pending').length;
    const memReservations = getAllInMemoryReservations();
    const activeReservationsList = memReservations.filter(
      (r: any) => r.status === 'active' && new Date(r.expiresAt).getTime() > now.getTime()
    );
    const expiringReservationsSoon = activeReservationsList.filter(
      (r: any) => new Date(r.expiresAt).getTime() <= soonThreshold.getTime()
    ).length;

    res.status(200).json(
      wrapEnvelope({
        usersTotal: getInMemoryUsersCount(),
        usersWeeklyDelta: null,
        verifiedPharmacies: Math.max(verifiedFromApps, verifiedFromStore),
        pendingPharmacies,
        searchesToday: null,
        peakSearchTime: null,
        activeReservations: activeReservationsList.length,
        expiringReservationsSoon,
        isDemoMetrics: false,
      })
    );
  } catch (err) {
    next(err);
  }
}

/**
 * Handles GET /admin/reservations
 * Lists platform reservations for Admin CSV export & oversight.
 */
export async function listAdminReservationsHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!isDatabaseConnected()) {
      const memRows = getAllInMemoryReservations()
        .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 500)
        .map((r: any) => ({
          reservationId: String(r._id || r.id),
          pharmacyName: r.pharmacyName || r.pharmacyId?.name || 'Pharmacy',
          medicineName: r.medicineName || r.medicineId?.brandName || r.medicineId?.name || 'Medicine',
          quantity: r.quantity || 1,
          status: r.status,
          createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : '',
          expiresAt: r.expiresAt ? new Date(r.expiresAt).toISOString() : '',
        }));
      res.status(200).json(wrapEnvelope(memRows));
      return;
    }
    const docs = await Reservation.find({})
      .populate('pharmacyId', 'name')
      .populate('medicineId', 'name brandName strength')
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();

    const rows = docs.map((r: any) => ({
      reservationId: String(r._id),
      pharmacyName: r.pharmacyId?.name || 'Pharmacy',
      medicineName: r.medicineId?.brandName || r.medicineId?.name || 'Medicine',
      quantity: r.quantity || 1,
      status: r.status,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : '',
      expiresAt: r.expiresAt ? new Date(r.expiresAt).toISOString() : '',
    }));

    res.status(200).json(wrapEnvelope(rows));
  } catch (err) {
    next(err);
  }
}

/**
 * Handles GET /admin/privacy-requests
 */
export async function listAdminPrivacyRequestsHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const items = await listAllPrivacyRequests();
    res.status(200).json(wrapEnvelope(items));
  } catch (err) {
    next(err);
  }
}

/**
 * Handles PATCH /admin/privacy-requests/:id
 */
export async function reviewAdminPrivacyRequestHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawId = req.params.id;
    const requestId = Array.isArray(rawId) ? rawId[0] : rawId;
    const { actor, actorId, actorRole } = getActorInfo(req);
    const updated = await reviewPrivacyRequest({
      requestId: String(requestId),
      status: req.body?.status,
      reviewNotes: String(req.body?.reviewNotes || ''),
      reviewedBy: actor,
    });

    await recordAuditEvent({
      actor,
      actorId,
      actorRole,
      action: 'REVIEW_PRIVACY_REQUEST',
      actionLabel: `Reviewed privacy request (${updated.requestType})`,
      target: updated.requesterEmail,
      targetId: updated.id,
      targetType: 'privacy_request',
      reason: updated.reviewNotes,
      outcome: `Status set to ${updated.status}`,
    });

    publishRealtimeEvent({
      event: 'privacy_request.updated',
      resourceId: updated.id,
      resourceType: 'privacy_request',
      data: {
        requestId: updated.id,
        requestType: updated.requestType,
        status: updated.status,
        requesterName: updated.requesterName,
        reviewedAt: updated.reviewedAt,
      },
      target: {
        roles: ['ADMIN'],
        userIds: updated.requesterId ? [String(updated.requesterId)] : [],
      },
    });

    res.status(200).json(wrapEnvelope(updated));
  } catch (err) {
    next(err);
  }
}

