// backend/src/controllers/stockReportController.ts
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../config/env';
import {
  submitStockReport,
  getOwnerStockReports,
  acknowledgeOwnerStockReport,
  listAdminStockReports,
  resolveAdminStockReport,
} from '../services/stockReportService';
import { wrapEnvelope } from '../utils/responseEnvelope';
import { recordAuditEvent } from '../services/auditService';

function extractOptionalReporterId(req: Request): string | undefined {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return undefined;
    const token = authHeader.substring(7).trim();
    if (!token) return undefined;
    const payload = jwt.verify(token, getJwtSecret()) as Record<string, unknown>;
    const rawId = payload?.userId || payload?.id || payload?._id || payload?.sub;
    return rawId ? String(rawId) : undefined;
  } catch {
    return undefined;
  }
}

export async function submitStockReportHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const reporterId = req.user?.userId || extractOptionalReporterId(req);
    const body = req.body || {};
    const created = await submitStockReport({
      pharmacyId: body.pharmacyId,
      pharmacyName: body.pharmacyName,
      medicineId: body.medicineId,
      medicineName: body.medicineName,
      issueType: body.issueType,
      reportedStatus: body.reportedStatus,
      notes: body.notes,
      reporterId,
      reporterEmail: body.reporterEmail,
    });
    res.status(201).json(wrapEnvelope(created));
  } catch (err) {
    next(err);
  }
}

export async function getOwnerStockReportsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const ownerId = req.user!.userId;
    const reports = await getOwnerStockReports(ownerId);
    res.status(200).json(wrapEnvelope(reports));
  } catch (err) {
    next(err);
  }
}

export async function acknowledgeOwnerStockReportHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const ownerId = req.user!.userId;
    const reportId = Array.isArray(req.params.reportId)
      ? req.params.reportId[0]
      : req.params.reportId;
    const updated = await acknowledgeOwnerStockReport(ownerId, String(reportId));
    res.status(200).json(wrapEnvelope(updated));
  } catch (err) {
    next(err);
  }
}

export async function listAdminStockReportsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const reports = await listAdminStockReports(status);
    res.status(200).json(wrapEnvelope(reports));
  } catch (err) {
    next(err);
  }
}

export async function resolveAdminStockReportHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const reportId = Array.isArray(req.params.reportId)
      ? req.params.reportId[0]
      : req.params.reportId;
    const status = req.body?.status === 'acknowledged' ? 'acknowledged' : 'resolved';
    const notes = typeof req.body?.resolutionNotes === 'string' ? req.body.resolutionNotes : undefined;
    const updated = await resolveAdminStockReport(
      String(reportId),
      status,
      notes,
      req.user?.userId,
      {
        outcome: notes,
        resolvedByName: req.user?.name || req.user?.email || 'Administrator',
      }
    );
    await recordAuditEvent({
      actor: req.user?.name || req.user?.email || 'Administrator',
      actorId: req.user?.userId || null,
      actorRole: req.user?.role || 'ADMIN',
      action: status === 'resolved' ? 'RESOLVE_REPORT' : 'ACKNOWLEDGE_REPORT',
      actionLabel: `${status === 'resolved' ? 'Resolved' : 'Reviewed'} availability report`,
      target: `${updated.pharmacyName || updated.pharmacyId} · ${updated.medicineName}`,
      targetId: updated.id,
      targetType: 'report',
      outcome: notes || `Marked ${status}`,
    });
    res.status(200).json(wrapEnvelope(updated));
  } catch (err) {
    next(err);
  }
}
