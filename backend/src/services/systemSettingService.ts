// backend/src/services/systemSettingService.ts
import { SystemSetting } from '../models/SystemSetting';
import { isFailClosedEnvironment } from '../config/env';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';

export const DEFAULT_STALE_THRESHOLD_HOURS = 24;
export const DEFAULT_UNVERIFIED_REPORT_THRESHOLD = 3;
export const DEFAULT_ALERT_RADIUS_KM = 5;
export const DEFAULT_RESERVATION_HOLD_HOURS = 2;

export interface QualityThresholds {
  staleThresholdHours: number;
  unverifiedReportThreshold: number;
  alertRadiusKm?: number;
  reservationHoldHours?: number;
  updatedAt?: string;
  updatedBy?: string | null;
}

// In-memory store for development fallback and unit tests when MongoDB is offline
const inMemorySystemSettings = new Map<string, any>();

let testStaleThresholdOverride: number | null = null;
const SETTINGS_CACHE_TTL_MS = 30_000;
let cachedDbQualityThresholds: { value: QualityThresholds; expiresAt: number } | null = null;

function isSettingsCacheEnabled(): boolean {
  return process.env.NODE_ENV !== 'test' && !process.env.JEST_WORKER_ID;
}

function invalidateSettingsCache(): void {
  cachedDbQualityThresholds = null;
}

function isConnected(): boolean {
  return isDatabaseConnected();
}

/**
 * Returns the effective stale threshold hours synchronously, taking into account:
 * 1. Test override (if set)
 * 2. Environment variable STALE_THRESHOLD_HOURS (if set and valid)
 * 3. Default fallback of 24 hours
 */
export function getEffectiveStaleThreshold(): number {
  if (testStaleThresholdOverride !== null && Number.isFinite(testStaleThresholdOverride) && testStaleThresholdOverride > 0) {
    return testStaleThresholdOverride;
  }

  const envVal = process.env.STALE_THRESHOLD_HOURS;
  if (envVal !== undefined && envVal.trim() !== '') {
    const parsed = Number(envVal);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }

  return DEFAULT_STALE_THRESHOLD_HOURS;
}

/**
 * Sets a test override for stale threshold hours (used for focused test scenarios).
 * Pass null to clear the override.
 */
export function setTestStaleThreshold(hours: number | null): void {
  testStaleThresholdOverride = hours !== null && Number.isFinite(hours) && hours > 0 ? hours : null;
}

/**
 * Reads the configured stale threshold hours.
 * Priority: Test override -> DB/in-memory configuration -> STALE_THRESHOLD_HOURS env -> default 24h.
 */
export async function getStaleThresholdHours(): Promise<number> {
  if (testStaleThresholdOverride !== null && Number.isFinite(testStaleThresholdOverride) && testStaleThresholdOverride > 0) {
    return testStaleThresholdOverride;
  }

  assertDatabaseAvailable();

  if (isConnected()) {
    if (isSettingsCacheEnabled() && cachedDbQualityThresholds && cachedDbQualityThresholds.expiresAt > Date.now()) {
      return cachedDbQualityThresholds.value.staleThresholdHours;
    }
    try {
      const doc = await SystemSetting.findOne({
        $or: [{ key: 'stale_threshold_hours' }, { key: 'quality_thresholds' }],
      }).lean();

      if (doc) {
        if (doc.key === 'stale_threshold_hours') {
          const val = Number(doc.value);
          if (Number.isFinite(val) && val > 0) return val;
        } else if (doc.key === 'quality_thresholds' && typeof doc.value === 'object' && doc.value !== null) {
          const val = Number((doc.value as any).staleThresholdHours);
          if (Number.isFinite(val) && val > 0) return val;
        }
      }
    } catch (err) {
      if (isFailClosedEnvironment()) {
        throw err;
      }
      // fallback to in-memory / env in development/test only
    }
  }

  if (!isFailClosedEnvironment()) {
    if (inMemorySystemSettings.has('stale_threshold_hours')) {
      const val = Number(inMemorySystemSettings.get('stale_threshold_hours'));
      if (Number.isFinite(val) && val > 0) return val;
    }

    if (inMemorySystemSettings.has('quality_thresholds')) {
      const raw = inMemorySystemSettings.get('quality_thresholds');
      if (raw && typeof raw === 'object') {
        const val = Number(raw.staleThresholdHours);
        if (Number.isFinite(val) && val > 0) return val;
      }
    }
  }

  return getEffectiveStaleThreshold();
}

/**
 * Configures the server-side stale threshold hours.
 */
export async function setStaleThresholdHours(hours: number, updatedBy?: string): Promise<number> {
  assertDatabaseAvailable();
  if (!Number.isFinite(hours) || hours <= 0) {
    throw new Error('Stale threshold hours must be a positive number.');
  }

  const now = new Date();
  if (isConnected()) {
    await SystemSetting.findOneAndUpdate(
      { key: 'stale_threshold_hours' },
      {
        key: 'stale_threshold_hours',
        value: hours,
        description: 'Hours after last stock update before a report is considered stale.',
        updatedBy: updatedBy || null,
        updatedAt: now,
      },
      { upsert: true, new: true }
    );
  } else {
    assertDatabaseAvailable();
  }

  if (!isFailClosedEnvironment()) {
    inMemorySystemSettings.set('stale_threshold_hours', hours);
  }
  invalidateSettingsCache();
  return hours;
}

/**
 * Retrieves the full quality thresholds (stale hours + report threshold).
 * Coordinated with Developer 3's moderation settings.
 */
export async function getQualityThresholds(): Promise<QualityThresholds> {
  assertDatabaseAvailable();

  let staleThresholdHours = getEffectiveStaleThreshold();
  let unverifiedReportThreshold = DEFAULT_UNVERIFIED_REPORT_THRESHOLD;
  let alertRadiusKm = DEFAULT_ALERT_RADIUS_KM;
  let reservationHoldHours = DEFAULT_RESERVATION_HOLD_HOURS;
  let updatedAt: string | undefined;
  let updatedBy: string | null | undefined;
  const envReports = process.env.UNVERIFIED_REPORT_THRESHOLD;
  if (envReports && !Number.isNaN(Number(envReports)) && Number(envReports) > 0) {
    unverifiedReportThreshold = Number(envReports);
  }

  if (testStaleThresholdOverride === null && isConnected()) {
    if (isSettingsCacheEnabled() && cachedDbQualityThresholds && cachedDbQualityThresholds.expiresAt > Date.now()) {
      return { ...cachedDbQualityThresholds.value };
    }
    try {
      const docs = await SystemSetting.find({
        key: { $in: ['stale_threshold_hours', 'unverified_report_threshold', 'quality_thresholds'] },
      }).lean();

      for (const doc of docs) {
        if (doc.key === 'stale_threshold_hours') {
          const val = Number(doc.value);
          if (Number.isFinite(val) && val > 0) staleThresholdHours = val;
        } else if (doc.key === 'unverified_report_threshold') {
          const val = Number(doc.value);
          if (Number.isFinite(val) && val > 0) unverifiedReportThreshold = val;
        } else if (doc.key === 'quality_thresholds' && typeof doc.value === 'object' && doc.value !== null) {
          const v = doc.value as any;
          if (Number.isFinite(Number(v.staleThresholdHours)) && Number(v.staleThresholdHours) > 0) {
            staleThresholdHours = Number(v.staleThresholdHours);
          }
          if (Number.isFinite(Number(v.unverifiedReportThreshold)) && Number(v.unverifiedReportThreshold) > 0) {
            unverifiedReportThreshold = Number(v.unverifiedReportThreshold);
          }
          if (Number.isFinite(Number(v.alertRadiusKm)) && Number(v.alertRadiusKm) > 0) {
            alertRadiusKm = Number(v.alertRadiusKm);
          }
          if (Number.isFinite(Number(v.reservationHoldHours)) && Number(v.reservationHoldHours) > 0) {
            reservationHoldHours = Number(v.reservationHoldHours);
          }
          if (doc.updatedAt) updatedAt = new Date(doc.updatedAt).toISOString();
          if (doc.updatedBy !== undefined) updatedBy = doc.updatedBy ? String(doc.updatedBy) : null;
        }
      }

      const result: QualityThresholds = {
        staleThresholdHours,
        unverifiedReportThreshold,
        alertRadiusKm,
        reservationHoldHours,
        ...(updatedAt ? { updatedAt } : {}),
        ...(updatedBy !== undefined ? { updatedBy } : {}),
      };

      if (isSettingsCacheEnabled()) {
        cachedDbQualityThresholds = {
          value: result,
          expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS,
        };
      }
      return result;
    } catch (err) {
      if (isFailClosedEnvironment()) {
        throw err;
      }
      // fallback in development/test only
    }
  } else if (isConnected()) {
    staleThresholdHours = await getStaleThresholdHours();
  }

  if (!isFailClosedEnvironment()) {
    if (testStaleThresholdOverride === null) {
      if (inMemorySystemSettings.has('stale_threshold_hours')) {
        const val = Number(inMemorySystemSettings.get('stale_threshold_hours'));
        if (Number.isFinite(val) && val > 0) staleThresholdHours = val;
      }
    }
    if (inMemorySystemSettings.has('unverified_report_threshold')) {
      const val = Number(inMemorySystemSettings.get('unverified_report_threshold'));
      if (Number.isFinite(val) && val > 0) unverifiedReportThreshold = val;
    }
    if (inMemorySystemSettings.has('quality_thresholds')) {
      const raw = inMemorySystemSettings.get('quality_thresholds');
      if (raw && typeof raw === 'object') {
        if (testStaleThresholdOverride === null && Number.isFinite(Number(raw.staleThresholdHours)) && Number(raw.staleThresholdHours) > 0) {
          staleThresholdHours = Number(raw.staleThresholdHours);
        }
        if (Number.isFinite(Number(raw.unverifiedReportThreshold)) && Number(raw.unverifiedReportThreshold) > 0) {
          unverifiedReportThreshold = Number(raw.unverifiedReportThreshold);
        }
        if (Number.isFinite(Number(raw.alertRadiusKm)) && Number(raw.alertRadiusKm) > 0) {
          alertRadiusKm = Number(raw.alertRadiusKm);
        }
        if (Number.isFinite(Number(raw.reservationHoldHours)) && Number(raw.reservationHoldHours) > 0) {
          reservationHoldHours = Number(raw.reservationHoldHours);
        }
        if (raw.updatedAt) updatedAt = String(raw.updatedAt);
        if (raw.updatedBy !== undefined) updatedBy = raw.updatedBy ? String(raw.updatedBy) : null;
      }
    }
  }

  return {
    staleThresholdHours,
    unverifiedReportThreshold,
    alertRadiusKm,
    reservationHoldHours,
    ...(updatedAt ? { updatedAt } : {}),
    ...(updatedBy !== undefined ? { updatedBy } : {}),
  };
}

/**
 * Updates quality thresholds in coordination with Developer 3.
 */
export async function setQualityThresholds(
  data: Partial<QualityThresholds>,
  updatedBy?: string
): Promise<QualityThresholds> {
  assertDatabaseAvailable();
  const current = await getQualityThresholds();
  const now = new Date();
  const next: QualityThresholds = {
    staleThresholdHours:
      typeof data.staleThresholdHours === 'number' && data.staleThresholdHours > 0
        ? data.staleThresholdHours
        : current.staleThresholdHours,
    unverifiedReportThreshold:
      typeof data.unverifiedReportThreshold === 'number' && data.unverifiedReportThreshold > 0
        ? data.unverifiedReportThreshold
        : current.unverifiedReportThreshold,
    alertRadiusKm:
      typeof data.alertRadiusKm === 'number' && data.alertRadiusKm > 0
        ? data.alertRadiusKm
        : current.alertRadiusKm ?? DEFAULT_ALERT_RADIUS_KM,
    reservationHoldHours:
      typeof data.reservationHoldHours === 'number' && data.reservationHoldHours > 0
        ? data.reservationHoldHours
        : current.reservationHoldHours ?? DEFAULT_RESERVATION_HOLD_HOURS,
    updatedAt: now.toISOString(),
    updatedBy: updatedBy || null,
  };

  if (isConnected()) {
    await SystemSetting.findOneAndUpdate(
      { key: 'quality_thresholds' },
      {
        key: 'quality_thresholds',
        value: next,
        description: 'Configured stale threshold hours and unverified discrepancy report threshold.',
        updatedBy: updatedBy || null,
        updatedAt: now,
      },
      { upsert: true, new: true }
    );
  } else {
    assertDatabaseAvailable();
  }

  if (!isFailClosedEnvironment()) {
    inMemorySystemSettings.set('quality_thresholds', next);
    inMemorySystemSettings.set('stale_threshold_hours', next.staleThresholdHours);
    inMemorySystemSettings.set('unverified_report_threshold', next.unverifiedReportThreshold);
  }
  invalidateSettingsCache();

  return next;
}

/**
 * Resets in-memory system settings and test overrides (used for test isolation).
 */
export function resetSystemSettingsStore(): void {
  inMemorySystemSettings.clear();
  testStaleThresholdOverride = null;
  invalidateSettingsCache();
}
