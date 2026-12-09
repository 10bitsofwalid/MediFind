// frontend/src/features/customer/services/reservationService.ts
// Customer reservation management service for medicine pickup holds & purchase history
import axios from 'axios';
import { api } from '../../../services/api';
import { isMockApiEnabled } from '../../../services/pharmacyService';

export interface CreateReservationPayload {
  pharmacyId: string;
  pharmacyName: string;
  pharmacyPhone?: string;
  pharmacyAddress?: string;
  medicineId: string;
  medicineName: string;
  genericName?: string;
  strength?: string;
  quantity: number;
  customerName?: string;
  customerPhone?: string;
  notes?: string;
}

export type ReservationStatus =
  | 'active'
  | 'pending'
  | 'confirmed'
  | 'ready_for_pickup'
  | 'completed'
  | 'cancelled'
  | 'expired';

export interface ReservationRecord extends CreateReservationPayload {
  id: string;
  userId?: string;
  status: ReservationStatus;
  createdAt: string;
  expiresAt: string; // Typically 2 hours from creation for Dhaka pharmacy holds
  confirmedAt?: string;
  collectedAt?: string;
  pickupCode: string; // 4-digit code to present at pharmacy counter
  isDemoData?: boolean;
}

const STORAGE_KEY = 'medifind_customer_reservations';
const SCOPED_PREFIX = 'medifind_customer_reservations_';
const DEMO_SEED_PREFIX = 'medifind_customer_profile_demo_seeded_';

function getCurrentStoredUser(): { id?: string; name?: string } | null {
  try {
    const raw = localStorage.getItem('user');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      id: typeof parsed.id === 'string' ? parsed.id : undefined,
      name: typeof parsed.name === 'string' ? parsed.name : undefined,
    };
  } catch {
    return null;
  }
}

function getScopedKey(userId?: string): string | null {
  const effectiveUserId = userId || getCurrentStoredUser()?.id;
  if (!effectiveUserId) return null;
  return `${SCOPED_PREFIX}${effectiveUserId}`;
}

function readListFromKey(key: string): ReservationRecord[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as ReservationRecord[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeReservationToKeys(record: ReservationRecord, userId?: string): void {
  const scopedKey = getScopedKey(userId || record.userId);
  const keys = scopedKey ? [scopedKey, STORAGE_KEY] : [STORAGE_KEY];

  for (const key of keys) {
    try {
      const existing = readListFromKey(key).filter((r) => r.id !== record.id);
      existing.unshift(record);
      localStorage.setItem(key, JSON.stringify(existing));
    } catch {
      // ignore local storage write failure
    }
  }
}

function mapServerStatus(
  rawStatus: unknown,
  expiresAtIso: string,
  confirmedAt?: unknown
): ReservationStatus {
  const cleaned = typeof rawStatus === 'string' ? rawStatus.trim().toLowerCase() : '';
  if (cleaned === 'collected' || cleaned === 'completed') return 'completed';
  if (cleaned === 'cancelled') return 'cancelled';
  if (cleaned === 'expired') return 'expired';
  if (cleaned === 'ready_for_pickup') return 'ready_for_pickup';
  if (cleaned === 'pending') return confirmedAt ? 'ready_for_pickup' : 'pending';
  if (cleaned === 'confirmed' || cleaned === 'active') {
    if (expiresAtIso && new Date(expiresAtIso).getTime() < Date.now()) {
      return 'expired';
    }
    return confirmedAt ? 'ready_for_pickup' : 'confirmed';
  }
  return 'confirmed';
}

function normalizeServerReservation(
  raw: unknown,
  fallbackCustomerName?: string
): ReservationRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const pharmacyObj =
    obj.pharmacyId && typeof obj.pharmacyId === 'object'
      ? (obj.pharmacyId as Record<string, unknown>)
      : null;
  const medicineObj =
    obj.medicineId && typeof obj.medicineId === 'object'
      ? (obj.medicineId as Record<string, unknown>)
      : null;

  const createdAt =
    typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString();
  const expiresAt =
    typeof obj.expiresAt === 'string'
      ? obj.expiresAt
      : new Date(new Date(createdAt).getTime() + 2 * 60 * 60 * 1000).toISOString();

  const pharmacyName =
    typeof pharmacyObj?.name === 'string'
      ? pharmacyObj.name
      : typeof obj.pharmacyName === 'string'
      ? obj.pharmacyName
      : 'Registered Pharmacy';

  const medicineName =
    typeof medicineObj?.brandName === 'string'
      ? medicineObj.brandName
      : typeof medicineObj?.name === 'string'
      ? medicineObj.name
      : typeof obj.medicineName === 'string'
      ? obj.medicineName
      : 'Medicine';

  const strength =
    typeof medicineObj?.strength === 'string'
      ? medicineObj.strength
      : typeof obj.strength === 'string'
      ? obj.strength
      : undefined;

  const fullMedicineName =
    strength && !medicineName.toLowerCase().includes(strength.toLowerCase())
      ? `${medicineName} ${strength}`
      : medicineName;

  const status = mapServerStatus(obj.status, expiresAt, obj.confirmedAt);

  return {
    id: String(obj._id || obj.id || `resv_${Date.now()}`),
    userId: typeof obj.customerId === 'string' ? obj.customerId : undefined,
    pharmacyId: String(pharmacyObj?._id || obj.pharmacyId || ''),
    pharmacyName,
    pharmacyPhone:
      typeof pharmacyObj?.phone === 'string' ? pharmacyObj.phone : undefined,
    pharmacyAddress:
      typeof pharmacyObj?.address === 'string' ? pharmacyObj.address : undefined,
    medicineId: String(medicineObj?._id || obj.medicineId || ''),
    medicineName: fullMedicineName,
    genericName:
      typeof medicineObj?.genericName === 'string' ? medicineObj.genericName : undefined,
    strength,
    quantity: typeof obj.quantity === 'number' && obj.quantity >= 1 ? obj.quantity : 1,
    customerName:
      typeof obj.customerName === 'string' && obj.customerName.trim()
        ? obj.customerName
        : fallbackCustomerName || 'Customer',
    status,
    createdAt,
    expiresAt,
    confirmedAt: typeof obj.confirmedAt === 'string' ? obj.confirmedAt : undefined,
    collectedAt:
      status === 'completed'
        ? typeof obj.collectedAt === 'string'
          ? obj.collectedAt
          : typeof obj.updatedAt === 'string'
          ? obj.updatedAt
          : createdAt
        : undefined,
    pickupCode: String(obj.pickupCode || '----'),
    notes:
      typeof obj.cancellationReason === 'string'
        ? obj.cancellationReason
        : typeof obj.notes === 'string'
        ? obj.notes
        : undefined,
  };
}

function buildDemoPurchaseHistory(userId: string, customerName?: string): ReservationRecord[] {
  const now = Date.now();
  const fourDaysAgo = new Date(now - 4 * 24 * 60 * 60 * 1000);
  const twelveDaysAgo = new Date(now - 12 * 24 * 60 * 60 * 1000);

  return [
    {
      id: `hist_${userId.slice(-4) || 'demo'}_101`,
      userId,
      pharmacyId: 'pharm-green-cross',
      pharmacyName: 'Green Cross Pharmacy',
      pharmacyPhone: '+8801711000001',
      pharmacyAddress: '14 Lake Road, Dhanmondi, Dhaka',
      medicineId: 'med-paracetamol-500',
      medicineName: 'Paracetamol 500 mg tablet',
      genericName: 'Paracetamol',
      strength: '500 mg',
      quantity: 2,
      customerName: customerName || 'Valued Customer',
      status: 'completed',
      createdAt: fourDaysAgo.toISOString(),
      expiresAt: new Date(fourDaysAgo.getTime() + 2 * 60 * 60 * 1000).toISOString(),
      collectedAt: new Date(fourDaysAgo.getTime() + 35 * 60 * 1000).toISOString(),
      pickupCode: '4821',
      notes: 'Picked up at counter',
      isDemoData: true,
    },
    {
      id: `hist_${userId.slice(-4) || 'demo'}_102`,
      userId,
      pharmacyId: 'pharm-carepoint',
      pharmacyName: 'CarePoint Pharmacy',
      pharmacyPhone: '+8801711000002',
      pharmacyAddress: '88 Satmasjid Road, Dhaka',
      medicineId: 'med-vitamin-d3',
      medicineName: 'Vitamin D3 1000 IU capsule',
      genericName: 'Cholecalciferol',
      strength: '1000 IU',
      quantity: 1,
      customerName: customerName || 'Valued Customer',
      status: 'completed',
      createdAt: twelveDaysAgo.toISOString(),
      expiresAt: new Date(twelveDaysAgo.getTime() + 2 * 60 * 60 * 1000).toISOString(),
      collectedAt: new Date(twelveDaysAgo.getTime() + 50 * 60 * 1000).toISOString(),
      pickupCode: '9154',
      notes: 'Picked up at counter',
      isDemoData: true,
    },
  ];
}

function hasAuthToken(): boolean {
  try {
    return typeof localStorage !== 'undefined' && Boolean(localStorage.getItem('token'));
  } catch {
    return false;
  }
}

export const reservationService = {
  /**
   * Submit a new customer medicine hold reservation
   */
  async createReservation(
    payload: CreateReservationPayload,
    userId?: string
  ): Promise<ReservationRecord> {
    if (!payload.pharmacyId) {
      throw new Error('Pharmacy ID is required to create a reservation.');
    }
    if (!payload.medicineName) {
      throw new Error('Medicine name is required to create a reservation.');
    }
    if (!payload.quantity || payload.quantity < 1) {
      throw new Error('Reservation quantity must be at least 1.');
    }

    const storedUser = getCurrentStoredUser();
    const resolvedUserId = userId || storedUser?.id;

    if (!isMockApiEnabled() && hasAuthToken()) {
      try {
        const res = await api.post('/v1/reservations', {
          pharmacyId: payload.pharmacyId,
          medicineId: payload.medicineId,
          quantity: payload.quantity,
          customerName: payload.customerName,
          customerPhone: payload.customerPhone,
          notes: payload.notes,
        });
        const serverData = res.data?.data ?? res.data;
        const normalized = serverData ? normalizeServerReservation(serverData) : null;
        const record: ReservationRecord = {
          ...payload,
          ...(normalized || {}),
          id: String(serverData?._id || serverData?.id || normalized?.id || `resv_${Date.now()}`),
          userId: resolvedUserId,
          pharmacyName: normalized?.pharmacyName || payload.pharmacyName,
          medicineName: normalized?.medicineName || payload.medicineName,
          status:
            (serverData?.status === 'active' ? 'confirmed' : serverData?.status) ||
            normalized?.status ||
            'confirmed',
          createdAt: serverData?.createdAt || normalized?.createdAt || new Date().toISOString(),
          expiresAt:
            serverData?.expiresAt ||
            normalized?.expiresAt ||
            new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
          pickupCode: String(serverData?.pickupCode || normalized?.pickupCode || ''),
        };
        writeReservationToKeys(record, resolvedUserId);
        try {
          window.dispatchEvent(
            new CustomEvent('medifind:reservation_created', { detail: record })
          );
        } catch {
          // ignore window event failure in non-browser tests
        }
        return record;
      } catch (err: unknown) {
        const serverMsg = axios.isAxiosError(err) ? err.response?.data?.error?.message : undefined;
        if (axios.isAxiosError(err) && err.response && serverMsg) {
          throw new Error(String(serverMsg), { cause: err });
        }
        throw new Error('Unable to submit reservation request. Please try again.', {
          cause: err,
        });
      }
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString();
    const pickupCode = Math.floor(1000 + Math.random() * 9000).toString();

    const record: ReservationRecord = {
      ...payload,
      id: `resv_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      userId: resolvedUserId,
      status: 'pending',
      createdAt: now.toISOString(),
      expiresAt,
      pickupCode,
    };

    try {
      writeReservationToKeys(record, resolvedUserId);
      window.dispatchEvent(
        new CustomEvent('medifind:reservation_created', { detail: record })
      );
    } catch (e) {
      console.warn('Unable to persist reservation to storage:', e);
    }

    return record;
  },

  /**
   * Fetch reservations from backend when authenticated, merged with any local session holds
   */
  async getMyReservations(userId?: string): Promise<ReservationRecord[]> {
    if (!isMockApiEnabled() && hasAuthToken()) {
      try {
        const res = await api.get('/v1/reservations/me');
        const list = Array.isArray(res.data?.data) ? res.data.data : [];
        return list
          .map((item: unknown) => normalizeServerReservation(item))
          .filter((item: ReservationRecord | null): item is ReservationRecord => item !== null);
      } catch {
        // Fallback to localStorage
      }
    }
    return this.getStoredReservations(userId);
  },

  /**
   * Get all reservations for the current customer session (synchronously from local cache)
   */
  getStoredReservations(userId?: string): ReservationRecord[] {
    const scopedKey = getScopedKey(userId);
    const legacy = readListFromKey(STORAGE_KEY);
    if (!scopedKey) {
      return legacy;
    }

    const scoped = readListFromKey(scopedKey);
    const resolvedUserId = userId || getCurrentStoredUser()?.id;
    const seen = new Set(scoped.map((r) => r.id));
    const merged = [...scoped];

    for (const item of legacy) {
      if (
        !seen.has(item.id) &&
        (!item.userId || !resolvedUserId || item.userId === resolvedUserId)
      ) {
        merged.push(item);
        seen.add(item.id);
      }
    }

    return merged.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  },

  /**
   * Fetch complete customer reservation & purchase history (live API or user-scoped mock store)
   */
  async getCustomerReservations(
    userId?: string,
    customerName?: string
  ): Promise<ReservationRecord[]> {
    const resolvedUserId = userId || getCurrentStoredUser()?.id;
    const resolvedName = customerName || getCurrentStoredUser()?.name;

    if (!isMockApiEnabled()) {
      try {
        const res = await api.get('/v1/reservations/me');
        const rawList = Array.isArray(res.data?.data)
          ? res.data.data
          : Array.isArray(res.data)
          ? res.data
          : [];
        const normalized = rawList
          .map((item: unknown) => normalizeServerReservation(item, resolvedName))
          .filter((item: ReservationRecord | null): item is ReservationRecord => item !== null)
          .sort(
            (a: ReservationRecord, b: ReservationRecord) =>
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );

        const scopedKey = getScopedKey(resolvedUserId);
        if (scopedKey) {
          localStorage.setItem(scopedKey, JSON.stringify(normalized));
        }
        return normalized;
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response?.data?.error?.message) {
          throw new Error(String(err.response.data.error.message), { cause: err });
        }
        throw new Error('Unable to load your reservation history right now.', {
          cause: err,
        });
      }
    }

    const existing = this.getStoredReservations(resolvedUserId);
    if (resolvedUserId) {
      const seedMarkerKey = `${DEMO_SEED_PREFIX}${resolvedUserId}`;
      const alreadySeeded = localStorage.getItem(seedMarkerKey) === 'true';
      const hasCompleted = existing.some((r) => r.status === 'completed');

      if (!alreadySeeded && !hasCompleted) {
        const demoHistory = buildDemoPurchaseHistory(resolvedUserId, resolvedName);
        const merged = [...existing, ...demoHistory].sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        const scopedKey = getScopedKey(resolvedUserId);
        if (scopedKey) {
          localStorage.setItem(scopedKey, JSON.stringify(merged));
        }
        localStorage.setItem(seedMarkerKey, 'true');
        return merged;
      }
    }

    return existing;
  },

  /**
   * Cancel an active reservation
   */
  async cancelReservation(
    reservationId: string,
    reason?: string,
    userId?: string
  ): Promise<ReservationRecord> {
    if (!isMockApiEnabled() && hasAuthToken() && !reservationId.startsWith('resv_local_')) {
      try {
        const res = await api.patch(`/v1/reservations/${encodeURIComponent(reservationId)}/cancel`, {
          reason,
        });
        if (res.data?.data) {
          const updated = normalizeServerReservation(res.data.data);
          if (updated) {
            window.dispatchEvent(new CustomEvent('medifind:reservation_updated', { detail: updated }));
            return updated;
          }
        }
      } catch (err: unknown) {
        const serverMsg = axios.isAxiosError(err) ? err.response?.data?.error?.message : undefined;
        if (axios.isAxiosError(err) && err.response && err.response.status !== 404 && serverMsg) {
          throw new Error(String(serverMsg), { cause: err });
        }
      }
    }

    const resolvedUserId = userId || getCurrentStoredUser()?.id;
    const list = this.getStoredReservations(resolvedUserId);
    const target = list.find((r) => r.id === reservationId);

    if (!target) {
      throw new Error(`Reservation ${reservationId} not found.`);
    }

    if (target.status === 'completed' || target.status === 'cancelled') {
      throw new Error(`Reservation is already ${target.status}.`);
    }

    if (!isMockApiEnabled() && /^[0-9a-fA-F]{24}$/.test(reservationId)) {
      try {
        await api.patch(`/v1/reservations/${encodeURIComponent(reservationId)}/cancel`, {
          reason,
        });
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response?.data?.error?.message) {
          throw new Error(String(err.response.data.error.message), { cause: err });
        }
        throw new Error('Unable to cancel reservation right now.', { cause: err });
      }
    }

    target.status = 'cancelled';
    if (reason) {
      target.notes = target.notes
        ? `${target.notes} | Cancelled: ${reason}`
        : `Cancelled: ${reason}`;
    }

    writeReservationToKeys(target, resolvedUserId);
    window.dispatchEvent(
      new CustomEvent('medifind:reservation_updated', { detail: target })
    );
    return target;
  },

  /**
   * Confirm pickup of an active hold so it moves into Previously Bought history
   */
  async collectReservation(
    reservationId: string,
    userId?: string
  ): Promise<ReservationRecord> {
    if (!isMockApiEnabled() && hasAuthToken() && !reservationId.startsWith('resv_local_')) {
      try {
        const res = await api.patch(`/v1/reservations/${encodeURIComponent(reservationId)}/collect`);
        if (res.data?.data) {
          const updated = normalizeServerReservation(res.data.data);
          if (updated) {
            writeReservationToKeys(updated, userId || updated.userId);
            window.dispatchEvent(new CustomEvent('medifind:reservation_updated', { detail: updated }));
            return updated;
          }
        }
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response?.data?.error?.message) {
          throw new Error(String(err.response.data.error.message), { cause: err });
        }
        throw new Error('Unable to update pickup status right now.', { cause: err });
      }
    }

    const resolvedUserId = userId || getCurrentStoredUser()?.id;
    const list = this.getStoredReservations(resolvedUserId);
    const target = list.find((r) => r.id === reservationId);

    if (!target) {
      throw new Error(`Reservation ${reservationId} not found.`);
    }

    if (target.status === 'completed') {
      return target;
    }

    if (target.status === 'cancelled' || target.status === 'expired' || this.isExpired(target)) {
      throw new Error('Only active holds can be marked as picked up.');
    }

    target.status = 'completed';
    target.collectedAt = new Date().toISOString();
    writeReservationToKeys(target, resolvedUserId);
    window.dispatchEvent(
      new CustomEvent('medifind:reservation_updated', { detail: target })
    );
    return target;
  },

  /**
   * Helper to check if a reservation has expired
   */
  isExpired(reservation: ReservationRecord): boolean {
    if (reservation.status === 'completed' || reservation.status === 'cancelled') {
      return false;
    }
    if (reservation.status === 'expired') {
      return true;
    }
    return new Date(reservation.expiresAt).getTime() < Date.now();
  },
};
