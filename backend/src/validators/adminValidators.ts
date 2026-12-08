// backend/src/validators/adminValidators.ts
import { ApplicationError } from '../utils/errors';
import type { VerificationStatus } from '../types/pharmacy';

export interface PaginationParams {
  page: number;
  limit: number;
}

/**
 * Parses and clamps pagination query parameters safely.
 */
export function parsePaginationParams(
  query: Record<string, unknown>,
  defaultLimit: number = 25
): PaginationParams {
  const rawPage = Number.parseInt(String(query.page ?? '1'), 10);
  const rawLimit = Number.parseInt(String(query.limit ?? String(defaultLimit)), 10);

  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(100, rawLimit) : defaultLimit;

  return { page, limit };
}

/**
 * Sanitizes an optional string query parameter.
 */
export function sanitizeQueryString(val: unknown, maxLength: number = 100): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLength);
}

const STATUS_ALIASES: Record<string, VerificationStatus> = {
  approve: 'verified',
  approved: 'verified',
  verified: 'verified',
  reject: 'rejected',
  rejected: 'rejected',
  suspend: 'suspended',
  suspended: 'suspended',
  reactivate: 'verified',
  pending: 'pending',
};

export interface ValidatedStatusDecision {
  status: VerificationStatus;
  reason?: string;
}

/**
 * Validates admin pharmacy verification/status change requests.
 * Rejections and suspensions strictly require a non-empty reason.
 */
export function validatePharmacyStatusDecision(
  body: Record<string, unknown> | undefined,
  forcedStatus?: VerificationStatus
): ValidatedStatusDecision {
  const rawStatus = forcedStatus
    ? forcedStatus
    : typeof body?.status === 'string'
    ? body.status.trim().toLowerCase()
    : typeof body?.action === 'string'
    ? body.action.trim().toLowerCase()
    : '';

  const normalized = STATUS_ALIASES[rawStatus];
  if (!normalized) {
    throw new ApplicationError(
      'Invalid pharmacy verification status. Allowed values: verified, rejected, suspended, pending.',
      'VALIDATION_ERROR',
      422,
      { status: 'Must be one of: verified, rejected, suspended, pending (or approve, reject, suspend, reactivate).' }
    );
  }

  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';

  if ((normalized === 'rejected' || normalized === 'suspended') && !reason) {
    throw new ApplicationError(
      `Please provide a clear reason before marking a pharmacy as ${normalized}.`,
      'VALIDATION_ERROR',
      422,
      { reason: `Reason is required when status is ${normalized}.` }
    );
  }

  return {
    status: normalized,
    reason: reason || undefined,
  };
}

export interface ValidatedMedicineCreate {
  name: string;
  brandName: string;
  genericName: string;
  form: string;
  dosageForm: string;
  strength: string;
  manufacturer?: string;
  category?: string;
  description?: string;
  prescriptionRequired: boolean;
  source: string;
  active: boolean;
}

const ALLOWED_CURATED_SOURCES = new Set([
  'dgda',
  'medex',
  'admin_curated',
  'who_essential',
  'national_formulary',
  'manual_verified',
]);

/**
 * Validates payload for creating a curated medicine catalogue entry.
 */
export function validateMedicineCreatePayload(
  body: Record<string, unknown> | undefined
): ValidatedMedicineCreate {
  const fields: Record<string, string> = {};

  const name = typeof body?.name === 'string' ? body.name.trim() : typeof body?.brandName === 'string' ? body.brandName.trim() : '';
  const genericName = typeof body?.genericName === 'string' ? body.genericName.trim() : '';
  const form = typeof body?.form === 'string' ? body.form.trim() : typeof body?.dosageForm === 'string' ? body.dosageForm.trim() : '';
  const strength = typeof body?.strength === 'string' ? body.strength.trim() : '';
  const rawSource = typeof body?.source === 'string' ? body.source.trim() : 'admin_curated';
  const normalizedSource = rawSource.toLowerCase().replace(/[\s-]+/g, '_');

  if (!name || name.length < 2) {
    fields.name = 'Medicine brand/display name is required (minimum 2 characters).';
  }
  if (!genericName || genericName.length < 2) {
    fields.genericName = 'Generic name is required (minimum 2 characters).';
  }
  if (!form) {
    fields.form = 'Dosage form is required (e.g., Tablet, Capsule, Syrup).';
  }
  if (!strength) {
    fields.strength = 'Strength is required (e.g., 500 mg).';
  }
  if (rawSource && !ALLOWED_CURATED_SOURCES.has(normalizedSource)) {
    fields.source = `Curated source must be one of: ${Array.from(ALLOWED_CURATED_SOURCES).join(', ')}.`;
  }
  if (body?.active !== undefined && typeof body.active !== 'boolean') {
    fields.active = 'Active state must be a boolean.';
  }

  if (Object.keys(fields).length > 0) {
    throw new ApplicationError(
      'Invalid medicine catalogue data.',
      'VALIDATION_ERROR',
      422,
      fields
    );
  }

  return {
    name,
    brandName: name,
    genericName,
    form,
    dosageForm: form,
    strength,
    manufacturer: typeof body?.manufacturer === 'string' ? body.manufacturer.trim() || undefined : undefined,
    category: typeof body?.category === 'string' ? body.category.trim() || undefined : undefined,
    description: typeof body?.description === 'string' ? body.description.trim() || undefined : undefined,
    prescriptionRequired: Boolean(body?.prescriptionRequired),
    source: normalizedSource,
    active: body?.active !== undefined ? Boolean(body.active) : true,
  };
}

/**
 * Validates partial payload for updating a curated medicine catalogue entry.
 */
export function validateMedicineUpdatePayload(
  body: Record<string, unknown> | undefined
): Partial<ValidatedMedicineCreate> {
  if (!body || typeof body !== 'object') {
    throw new ApplicationError('Update payload is required.', 'VALIDATION_ERROR', 422);
  }

  const fields: Record<string, string> = {};
  const update: Partial<ValidatedMedicineCreate> = {};

  if (body.name !== undefined || body.brandName !== undefined) {
    const val = typeof body.name === 'string' ? body.name.trim() : typeof body.brandName === 'string' ? body.brandName.trim() : '';
    if (!val || val.length < 2) {
      fields.name = 'Medicine name cannot be empty (minimum 2 characters).';
    } else {
      update.name = val;
      update.brandName = val;
    }
  }

  if (body.genericName !== undefined) {
    const val = typeof body.genericName === 'string' ? body.genericName.trim() : '';
    if (!val || val.length < 2) {
      fields.genericName = 'Generic name cannot be empty (minimum 2 characters).';
    } else {
      update.genericName = val;
    }
  }

  if (body.form !== undefined || body.dosageForm !== undefined) {
    const val = typeof body.form === 'string' ? body.form.trim() : typeof body.dosageForm === 'string' ? body.dosageForm.trim() : '';
    if (!val) {
      fields.form = 'Dosage form cannot be empty.';
    } else {
      update.form = val;
      update.dosageForm = val;
    }
  }

  if (body.strength !== undefined) {
    const val = typeof body.strength === 'string' ? body.strength.trim() : '';
    if (!val) {
      fields.strength = 'Strength cannot be empty.';
    } else {
      update.strength = val;
    }
  }

  if (body.source !== undefined) {
    const val = typeof body.source === 'string' ? body.source.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
    if (!val || !ALLOWED_CURATED_SOURCES.has(val)) {
      fields.source = `Curated source must be one of: ${Array.from(ALLOWED_CURATED_SOURCES).join(', ')}.`;
    } else {
      update.source = val;
    }
  }

  if (body.active !== undefined) {
    if (typeof body.active !== 'boolean') {
      fields.active = 'Active state must be a boolean.';
    } else {
      update.active = body.active;
    }
  }

  if (body.manufacturer !== undefined) {
    update.manufacturer = typeof body.manufacturer === 'string' ? body.manufacturer.trim() || undefined : undefined;
  }
  if (body.category !== undefined) {
    update.category = typeof body.category === 'string' ? body.category.trim() || undefined : undefined;
  }
  if (body.description !== undefined) {
    update.description = typeof body.description === 'string' ? body.description.trim() || undefined : undefined;
  }
  if (body.prescriptionRequired !== undefined) {
    update.prescriptionRequired = Boolean(body.prescriptionRequired);
  }

  if (Object.keys(fields).length > 0) {
    throw new ApplicationError(
      'Invalid medicine update payload.',
      'VALIDATION_ERROR',
      422,
      fields
    );
  }

  return update;
}

/**
 * Validates availability report resolution payload.
 */
export function validateReportResolutionPayload(body: Record<string, unknown> | undefined): {
  status: 'acknowledged' | 'resolved';
  outcome: string;
  reason: string;
} {
  const fields: Record<string, string> = {};
  const rawStatus = typeof body?.status === 'string' ? body.status.trim().toLowerCase() : 'resolved';
  const outcome = typeof body?.outcome === 'string' ? body.outcome.trim() : '';
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';

  if (rawStatus !== 'acknowledged' && rawStatus !== 'resolved') {
    fields.status = 'Status must be "acknowledged" or "resolved".';
  }
  if (!outcome) {
    fields.outcome = 'Resolution outcome is required.';
  }
  if (!reason) {
    fields.reason = 'Resolution reason is required.';
  }

  if (Object.keys(fields).length > 0) {
    throw new ApplicationError(
      'Invalid report resolution payload.',
      'VALIDATION_ERROR',
      422,
      fields
    );
  }

  return {
    status: rawStatus as 'acknowledged' | 'resolved',
    outcome,
    reason,
  };
}

export interface ValidatedPlatformSettings {
  staleThresholdHours?: number;
  unverifiedReportThreshold?: number;
  alertRadiusKm?: number;
  reservationHoldHours?: number;
}

/**
 * Validates platform settings / quality thresholds update payload.
 * Accepts both backend names (staleThresholdHours, unverifiedReportThreshold)
 * and frontend aliases (staleStockHours, reportThreshold).
 */
export function validatePlatformSettingsPayload(
  body: Record<string, unknown> | undefined
): ValidatedPlatformSettings {
  if (!body || typeof body !== 'object') {
    throw new ApplicationError('Settings payload is required.', 'VALIDATION_ERROR', 422);
  }

  const fields: Record<string, string> = {};
  const result: ValidatedPlatformSettings = {};

  const rawStale = body.staleThresholdHours ?? body.staleStockHours;
  if (rawStale !== undefined) {
    const val = Number(rawStale);
    if (!Number.isFinite(val) || val < 1 || val > 168) {
      fields.staleThresholdHours = 'Stale stock period must be between 1 and 168 hours.';
    } else {
      result.staleThresholdHours = val;
    }
  }

  const rawReport = body.unverifiedReportThreshold ?? body.reportThreshold;
  if (rawReport !== undefined) {
    const val = Number(rawReport);
    if (!Number.isFinite(val) || val < 1 || val > 50) {
      fields.unverifiedReportThreshold = 'Report threshold must be between 1 and 50 reports.';
    } else {
      result.unverifiedReportThreshold = val;
    }
  }

  if (body.alertRadiusKm !== undefined) {
    const val = Number(body.alertRadiusKm);
    if (!Number.isFinite(val) || val < 1 || val > 50) {
      fields.alertRadiusKm = 'Alert radius must be between 1 and 50 km.';
    } else {
      result.alertRadiusKm = val;
    }
  }

  if (body.reservationHoldHours !== undefined) {
    const val = Number(body.reservationHoldHours);
    if (!Number.isFinite(val) || val < 1 || val > 24) {
      fields.reservationHoldHours = 'Reservation hold duration must be between 1 and 24 hours.';
    } else {
      result.reservationHoldHours = val;
    }
  }

  if (Object.keys(fields).length > 0) {
    throw new ApplicationError(
      'Invalid platform settings values.',
      'VALIDATION_ERROR',
      422,
      fields
    );
  }

  if (Object.keys(result).length === 0) {
    throw new ApplicationError(
      'At least one setting field must be provided.',
      'VALIDATION_ERROR',
      422
    );
  }

  return result;
}
