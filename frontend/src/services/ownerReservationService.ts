// frontend/src/services/ownerReservationService.ts
import axios from 'axios';
import { api } from './api';
import { isMockApiEnabled } from './pharmacyService';
import type { ReservationRecord } from '../features/customer/services/reservationService';

export type OwnerReservationStatus =
  | 'active'
  | 'confirmed'
  | 'collected'
  | 'cancelled'
  | 'expired';

export interface OwnerReservationRecord {
  id: string;
  pharmacyId: string;
  medicineId: string;
  medicineName: string;
  genericName?: string;
  strength?: string;
  form?: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  quantity: number;
  pickupCode: string;
  status: OwnerReservationStatus;
  rawStatus: 'active' | 'collected' | 'cancelled' | 'expired';
  isConfirmed: boolean;
  confirmedAt?: string;
  collectedAt?: string;
  expiresAt: string;
  createdAt: string;
  updatedAt?: string;
  notes?: string;
  cancellationReason?: string;
  isDemoData?: boolean;
}

export interface OwnerReservationSummary {
  total: number;
  active: number;
  pendingConfirmation: number;
  confirmed: number;
  collected: number;
  cancelled: number;
  expired: number;
}

export interface OwnerReservationsResult {
  reservations: OwnerReservationRecord[];
  summary: OwnerReservationSummary;
}

const CUSTOMER_RESV_STORAGE_KEY = 'medifind_customer_reservations';
const CUSTOMER_RESV_PREFIX = 'medifind_customer_reservations_';
const MOCK_OWNER_SEEDED_PREFIX = 'medifind_mock_owner_resv_seeded_';
const MOCK_STOCK_STORAGE_KEY = 'medifind_mock_stock_inventory';

function mapCustomerRecordToOwner(rec: ReservationRecord): OwnerReservationRecord {
  const now = Date.now();
  const expired =
    rec.status === 'expired' ||
    ((rec.status === 'pending' || rec.status === 'confirmed' || rec.status === 'ready_for_pickup') &&
      new Date(rec.expiresAt).getTime() <= now);

  let status: OwnerReservationStatus;
  let rawStatus: OwnerReservationRecord['rawStatus'];

  if (rec.status === 'completed') {
    status = 'collected';
    rawStatus = 'collected';
  } else if (rec.status === 'cancelled') {
    status = 'cancelled';
    rawStatus = 'cancelled';
  } else if (expired) {
    status = 'expired';
    rawStatus = 'expired';
  } else if (rec.status === 'ready_for_pickup' || rec.confirmedAt) {
    status = 'confirmed';
    rawStatus = 'active';
  } else {
    status = 'active';
    rawStatus = 'active';
  }

  return {
    id: rec.id,
    pharmacyId: rec.pharmacyId,
    medicineId: rec.medicineId,
    medicineName: rec.medicineName,
    genericName: rec.genericName,
    strength: rec.strength,
    customerId: rec.userId || 'customer',
    customerName: rec.customerName || 'Walk-in Customer',
    customerPhone: rec.customerPhone,
    quantity: rec.quantity,
    pickupCode: rec.pickupCode,
    status,
    rawStatus,
    isConfirmed: status === 'confirmed' || Boolean(rec.confirmedAt),
    confirmedAt: rec.confirmedAt,
    collectedAt: rec.collectedAt,
    expiresAt: rec.expiresAt,
    createdAt: rec.createdAt,
    notes: rec.notes,
    isDemoData: rec.isDemoData,
  };
}

function collectAllMockReservationKeys(): string[] {
  const keys = new Set<string>([CUSTOMER_RESV_STORAGE_KEY]);
  if (typeof localStorage === 'undefined') return Array.from(keys);
  for (let i = 0; i < localStorage.length; i += 1) {
    const k = localStorage.key(i);
    if (k && k.startsWith(CUSTOMER_RESV_PREFIX)) {
      keys.add(k);
    }
  }
  return Array.from(keys);
}

function readMockReservationsForPharmacy(pharmacyId: string): ReservationRecord[] {
  const byId = new Map<string, ReservationRecord>();
  for (const key of collectAllMockReservationKeys()) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      for (const item of parsed as ReservationRecord[]) {
        if (item && item.pharmacyId === pharmacyId && item.id) {
          const existing = byId.get(item.id);
          if (!existing || new Date(item.createdAt).getTime() >= new Date(existing.createdAt).getTime()) {
            byId.set(item.id, item);
          }
        }
      }
    } catch {
      // ignore malformed storage entry
    }
  }

  const seedMarker = `${MOCK_OWNER_SEEDED_PREFIX}${pharmacyId}`;
  if (byId.size === 0 && typeof localStorage !== 'undefined' && localStorage.getItem(seedMarker) !== 'true') {
    const now = Date.now();
    const demoHolds: ReservationRecord[] = [
      {
        id: `resv_demo_${pharmacyId.slice(-4)}_1`,
        userId: 'demo-customer-1',
        pharmacyId,
        pharmacyName: 'Verified Pharmacy',
        medicineId: 'med-paracetamol-500',
        medicineName: 'Paracetamol 500 mg tablet',
        genericName: 'Paracetamol',
        strength: '500 mg',
        quantity: 2,
        customerName: 'Nadia Rahman',
        customerPhone: '+8801711223344',
        notes: 'Will arrive within 30 minutes',
        status: 'pending',
        createdAt: new Date(now - 18 * 60 * 1000).toISOString(),
        expiresAt: new Date(now + 102 * 60 * 1000).toISOString(),
        pickupCode: '4729',
        isDemoData: true,
      },
      {
        id: `resv_demo_${pharmacyId.slice(-4)}_2`,
        userId: 'demo-customer-2',
        pharmacyId,
        pharmacyName: 'Verified Pharmacy',
        medicineId: 'med-seclo-20',
        medicineName: 'Seclo 20 mg capsule',
        genericName: 'Omeprazole',
        strength: '20 mg',
        quantity: 1,
        customerName: 'Tariq Hasan',
        customerPhone: '+8801819445566',
        status: 'ready_for_pickup',
        confirmedAt: new Date(now - 25 * 60 * 1000).toISOString(),
        createdAt: new Date(now - 45 * 60 * 1000).toISOString(),
        expiresAt: new Date(now + 75 * 60 * 1000).toISOString(),
        pickupCode: '8315',
        isDemoData: true,
      },
    ];
    try {
      const existingGlobal = JSON.parse(localStorage.getItem(CUSTOMER_RESV_STORAGE_KEY) || '[]');
      const merged = [...demoHolds, ...(Array.isArray(existingGlobal) ? existingGlobal : [])];
      localStorage.setItem(CUSTOMER_RESV_STORAGE_KEY, JSON.stringify(merged));
      localStorage.setItem(seedMarker, 'true');
      demoHolds.forEach((h) => byId.set(h.id, h));
    } catch {
      // ignore storage errors
    }
  }

  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

function updateMockReservationAcrossKeys(
  reservationId: string,
  updater: (rec: ReservationRecord) => ReservationRecord
): ReservationRecord | null {
  let updatedRecord: ReservationRecord | null = null;
  for (const key of collectAllMockReservationKeys()) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      let changed = false;
      const next = (parsed as ReservationRecord[]).map((item) => {
        if (item.id === reservationId) {
          changed = true;
          updatedRecord = updater({ ...item });
          return updatedRecord;
        }
        return item;
      });
      if (changed) {
        localStorage.setItem(key, JSON.stringify(next));
      }
    } catch {
      // ignore malformed entry
    }
  }
  if (updatedRecord && typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('medifind:reservation_updated', { detail: updatedRecord }));
    } catch {
      // ignore in non-browser tests
    }
  }
  return updatedRecord;
}

function deductMockPharmacyStock(pharmacyId: string, medicineId: string, quantity: number): void {
  try {
    const key = `${MOCK_STOCK_STORAGE_KEY}_${pharmacyId}`;
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return;
    let changed = false;
    const now = new Date().toISOString();
    const updated = list.map((item: Record<string, unknown>) => {
      if (item.medicineId === medicineId && typeof item.quantity === 'number') {
        changed = true;
        const nextQty = Math.max(0, item.quantity - quantity);
        return {
          ...item,
          quantity: nextQty,
          status: nextQty === 0 ? 'out' : item.status,
          updatedAt: now,
        };
      }
      return item;
    });
    if (changed) {
      localStorage.setItem(key, JSON.stringify(updated));
    }
  } catch {
    // ignore storage errors
  }
}

function computeSummary(list: OwnerReservationRecord[]): OwnerReservationSummary {
  const summary: OwnerReservationSummary = {
    total: list.length,
    active: 0,
    pendingConfirmation: 0,
    confirmed: 0,
    collected: 0,
    cancelled: 0,
    expired: 0,
  };
  for (const item of list) {
    if (item.status === 'active') {
      summary.active += 1;
      summary.pendingConfirmation += 1;
    } else if (item.status === 'confirmed') {
      summary.active += 1;
      summary.confirmed += 1;
    } else if (item.status === 'collected') {
      summary.collected += 1;
    } else if (item.status === 'cancelled') {
      summary.cancelled += 1;
    } else if (item.status === 'expired') {
      summary.expired += 1;
    }
  }
  return summary;
}

function mapAxiosError(err: unknown, fallback: string): Error {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as Record<string, unknown> | undefined;
    const errorObj =
      data?.error && typeof data.error === 'object'
        ? (data.error as Record<string, unknown>)
        : undefined;
    const msg =
      typeof errorObj?.message === 'string'
        ? errorObj.message
        : typeof data?.message === 'string'
        ? data.message
        : undefined;
    if (msg && msg.trim()) {
      return new Error(msg.trim());
    }
  }
  return err instanceof Error ? err : new Error(fallback);
}

export const ownerReservationService = {
  async getReservations(
    pharmacyId: string,
    filters?: { status?: string; q?: string }
  ): Promise<OwnerReservationsResult> {
    if (isMockApiEnabled()) {
      await new Promise((r) => setTimeout(r, 140));
      const all = readMockReservationsForPharmacy(pharmacyId).map(mapCustomerRecordToOwner);
      const summary = computeSummary(all);
      let filtered = all;
      const st = (filters?.status || '').trim().toLowerCase();
      if (st && st !== 'all') {
        if (st === 'active') {
          filtered = filtered.filter((r) => r.status === 'active' || r.status === 'confirmed');
        } else if (st === 'pending') {
          filtered = filtered.filter((r) => r.status === 'active');
        } else {
          filtered = filtered.filter((r) => r.status === st);
        }
      }
      const q = (filters?.q || '').trim().toLowerCase();
      if (q) {
        filtered = filtered.filter((r) =>
          `${r.pickupCode} ${r.medicineName} ${r.genericName || ''} ${r.customerName} ${r.customerPhone || ''}`
            .toLowerCase()
            .includes(q)
        );
      }
      return { reservations: filtered, summary };
    }

    try {
      const params: Record<string, string> = {};
      if (filters?.status && filters.status !== 'all') params.status = filters.status;
      if (filters?.q?.trim()) params.q = filters.q.trim();
      const res = await api.get('/owner/reservations', {
        params: Object.keys(params).length > 0 ? params : undefined,
      });
      const list = Array.isArray(res.data?.data) ? res.data.data : [];
      const summary: OwnerReservationSummary = res.data?.summary || computeSummary(list);
      return { reservations: list, summary };
    } catch (err) {
      throw mapAxiosError(err, 'Unable to load customer pickup reservations.');
    }
  },

  async confirmHold(pharmacyId: string, reservationId: string): Promise<OwnerReservationRecord> {
    if (isMockApiEnabled()) {
      await new Promise((r) => setTimeout(r, 140));
      const nowIso = new Date().toISOString();
      const updated = updateMockReservationAcrossKeys(reservationId, (rec) => {
        if (rec.pharmacyId !== pharmacyId) return rec;
        return {
          ...rec,
          status: 'ready_for_pickup',
          confirmedAt: nowIso,
        };
      });
      if (!updated) throw new Error('Reservation hold not found.');
      return mapCustomerRecordToOwner(updated);
    }

    try {
      const res = await api.post(`/owner/reservations/${encodeURIComponent(reservationId)}/confirm`);
      return res.data?.data ?? res.data;
    } catch (err) {
      throw mapAxiosError(err, 'Unable to confirm reservation hold.');
    }
  },

  async collectHold(
    pharmacyId: string,
    reservationId: string,
    pickupCode?: string
  ): Promise<OwnerReservationRecord> {
    if (isMockApiEnabled()) {
      await new Promise((r) => setTimeout(r, 160));
      const current = readMockReservationsForPharmacy(pharmacyId).find((r) => r.id === reservationId);
      if (!current) throw new Error('Reservation hold not found.');
      if (pickupCode && pickupCode.trim() !== String(current.pickupCode).trim()) {
        throw new Error('Pickup verification code does not match. Ask the customer to confirm their 4-digit code.');
      }
      const nowIso = new Date().toISOString();
      const updated = updateMockReservationAcrossKeys(reservationId, (rec) => ({
        ...rec,
        status: 'completed',
        collectedAt: nowIso,
      }));
      if (!updated) throw new Error('Reservation hold not found.');
      deductMockPharmacyStock(pharmacyId, updated.medicineId, updated.quantity);
      return mapCustomerRecordToOwner(updated);
    }

    try {
      const res = await api.post(`/owner/reservations/${encodeURIComponent(reservationId)}/collect`, {
        pickupCode: pickupCode?.trim() || undefined,
      });
      return res.data?.data ?? res.data;
    } catch (err) {
      throw mapAxiosError(err, 'Unable to mark reservation as collected.');
    }
  },

  async releaseHold(
    pharmacyId: string,
    reservationId: string,
    reason: string
  ): Promise<OwnerReservationRecord> {
    const cleanReason = reason.trim();
    if (!cleanReason) {
      throw new Error('Please provide a reason before releasing this hold.');
    }

    if (isMockApiEnabled()) {
      await new Promise((r) => setTimeout(r, 140));
      const updated = updateMockReservationAcrossKeys(reservationId, (rec) => {
        if (rec.pharmacyId !== pharmacyId) return rec;
        return {
          ...rec,
          status: 'cancelled',
          notes: rec.notes ? `${rec.notes} | Released: ${cleanReason}` : `Released by pharmacy: ${cleanReason}`,
        };
      });
      if (!updated) throw new Error('Reservation hold not found.');
      return mapCustomerRecordToOwner(updated);
    }

    try {
      const res = await api.post(`/owner/reservations/${encodeURIComponent(reservationId)}/release`, {
        reason: cleanReason,
      });
      return res.data?.data ?? res.data;
    } catch (err) {
      throw mapAxiosError(err, 'Unable to release reservation hold.');
    }
  },
};
