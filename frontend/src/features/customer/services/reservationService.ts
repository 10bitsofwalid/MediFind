// frontend/src/features/customer/services/reservationService.ts
// Customer reservation management service for medicine pickup holds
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
  status: ReservationStatus;
  createdAt: string;
  expiresAt: string; // Typically 2 hours from creation for Dhaka pharmacy holds
  pickupCode: string; // 4-digit code to present at pharmacy counter
}

const STORAGE_KEY = 'medifind_customer_reservations';

function hasAuthToken(): boolean {
  try {
    return typeof localStorage !== 'undefined' && Boolean(localStorage.getItem('token'));
  } catch {
    return false;
  }
}

function normalizeServerReservation(raw: any): ReservationRecord {
  const pharmaObj = typeof raw.pharmacyId === 'object' && raw.pharmacyId ? raw.pharmacyId : null;
  const medObj = typeof raw.medicineId === 'object' && raw.medicineId ? raw.medicineId : null;
  return {
    id: String(raw._id || raw.id),
    pharmacyId: String(pharmaObj?._id || raw.pharmacyId || ''),
    pharmacyName: pharmaObj?.name || raw.pharmacyName || 'Verified Pharmacy',
    pharmacyPhone: pharmaObj?.phone || raw.pharmacyPhone,
    pharmacyAddress: pharmaObj?.address || raw.pharmacyAddress,
    medicineId: String(medObj?._id || raw.medicineId || ''),
    medicineName: medObj?.brandName || raw.medicineName || 'Medicine',
    genericName: medObj?.genericName || raw.genericName,
    strength: medObj?.strength || raw.strength,
    quantity: Number(raw.quantity || 1),
    status: raw.status || 'active',
    createdAt: raw.createdAt || new Date().toISOString(),
    expiresAt: raw.expiresAt || new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
    pickupCode: String(raw.pickupCode || ''),
    notes: raw.cancellationReason || raw.notes,
  };
}

export const reservationService = {
  /**
   * Submit a new customer medicine hold reservation
   */
  async createReservation(payload: CreateReservationPayload): Promise<ReservationRecord> {
    if (!payload.pharmacyId) {
      throw new Error('Pharmacy ID is required to create a reservation.');
    }
    if (!payload.medicineName) {
      throw new Error('Medicine name is required to create a reservation.');
    }
    if (!payload.quantity || payload.quantity < 1) {
      throw new Error('Reservation quantity must be at least 1.');
    }

    if (!isMockApiEnabled() && hasAuthToken()) {
      try {
        const res = await api.post('/v1/reservations', {
          pharmacyId: payload.pharmacyId,
          medicineId: payload.medicineId,
          quantity: payload.quantity,
        });
        const serverRecord = res.data?.data ? normalizeServerReservation(res.data.data) : null;
        if (serverRecord) {
          serverRecord.pharmacyName = serverRecord.pharmacyName || payload.pharmacyName;
          serverRecord.medicineName = serverRecord.medicineName || payload.medicineName;
          try {
            const existing = this.getStoredReservations();
            existing.unshift(serverRecord);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(existing));
          } catch {
            // ignore local cache failure
          }
          window.dispatchEvent(new CustomEvent('medifind:reservation_created', { detail: serverRecord }));
          return serverRecord;
        }
      } catch (err: any) {
        const serverMsg = err?.response?.data?.error?.message;
        if (err?.response && serverMsg) {
          throw new Error(serverMsg, { cause: err });
        }
        throw new Error('Unable to submit reservation request. Please try again.', { cause: err });
      }
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString();
    const pickupCode = Math.floor(1000 + Math.random() * 9000).toString();

    const record: ReservationRecord = {
      ...payload,
      id: `resv_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      status: 'active',
      createdAt: now.toISOString(),
      expiresAt,
      pickupCode,
    };

    try {
      const existing = this.getStoredReservations();
      existing.unshift(record);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(existing));
      window.dispatchEvent(new CustomEvent('medifind:reservation_created', { detail: record }));
    } catch (e) {
      console.warn('Unable to persist reservation to storage:', e);
    }

    return record;
  },

  /**
   * Fetch reservations from backend when authenticated, merged with any local session holds
   */
  async getMyReservations(): Promise<ReservationRecord[]> {
    if (hasAuthToken()) {
      try {
        const res = await api.get('/v1/reservations/me');
        const list = Array.isArray(res.data?.data) ? res.data.data : [];
        return list.map(normalizeServerReservation);
      } catch {
        // Fallback to localStorage
      }
    }
    return this.getStoredReservations();
  },

  /**
   * Get all reservations for the current customer session (sync helper)
   */
  getStoredReservations(): ReservationRecord[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },

  /**
   * Cancel an active reservation
   */
  async cancelReservation(reservationId: string, reason?: string): Promise<ReservationRecord> {
    if (hasAuthToken() && !reservationId.startsWith('resv_local_')) {
      try {
        const res = await api.patch(`/v1/reservations/${encodeURIComponent(reservationId)}/cancel`, {
          reason,
        });
        if (res.data?.data) {
          const updated = normalizeServerReservation(res.data.data);
          window.dispatchEvent(new CustomEvent('medifind:reservation_updated', { detail: updated }));
          return updated;
        }
      } catch (err: any) {
        const serverMsg = err?.response?.data?.error?.message;
        if (err?.response && err.response.status !== 404 && serverMsg) {
          throw new Error(serverMsg);
        }
      }
    }

    const list = this.getStoredReservations();
    const target = list.find((r) => r.id === reservationId);

    if (!target) {
      throw new Error(`Reservation ${reservationId} not found.`);
    }

    if (target.status === 'completed' || target.status === 'cancelled') {
      throw new Error(`Reservation is already ${target.status}.`);
    }

    if (!isMockApiEnabled() && /^[0-9a-fA-F]{24}$/.test(reservationId)) {
      try {
        await api.patch(`/v1/reservations/${encodeURIComponent(reservationId)}/cancel`, { reason });
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response?.data?.error?.message) {
          throw new Error(String(err.response.data.error.message), { cause: err });
        }
        throw new Error('Unable to cancel reservation right now.', { cause: err });
      }
    }

    target.status = 'cancelled';
    if (reason) {
      target.notes = target.notes ? `${target.notes} | Cancelled: ${reason}` : `Cancelled: ${reason}`;
    }

    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent('medifind:reservation_updated', { detail: target }));
    return target;
  },

  /**
   * Helper to check if a reservation has expired
   */
  isExpired(reservation: ReservationRecord): boolean {
    if (reservation.status === 'completed' || reservation.status === 'cancelled') {
      return false;
    }
    return new Date(reservation.expiresAt).getTime() < Date.now();
  },
};
