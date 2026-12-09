// frontend/src/features/customer/services/alertService.ts
// Service for subscribing to medicine restock/availability alerts
import axios from 'axios';
import { api } from '../../../services/api';
import { isMockApiEnabled } from '../../../services/pharmacyService';

export interface StockAlertSubscription {
  id: string;
  medicineId?: string;
  medicineName: string;
  genericName?: string;
  strength?: string;
  area: string;
  emailOrPhone: string;
  createdAt: string;
  notifiedAt?: string;
  notifiedPharmacyId?: string;
  notifiedPharmacyName?: string;
  status: 'active' | 'notified' | 'cancelled';
}

const STORAGE_KEY = 'medifind_stock_alerts';

function hasAuthToken(): boolean {
  try {
    return typeof localStorage !== 'undefined' && Boolean(localStorage.getItem('token'));
  } catch {
    return false;
  }
}

function normalizeServerSubscription(raw: Record<string, unknown>): StockAlertSubscription {
  return {
    id: String(raw._id || raw.id),
    medicineId: raw.medicineId ? String(raw.medicineId) : undefined,
    medicineName: typeof raw.medicineName === 'string' && raw.medicineName ? raw.medicineName : 'Medicine',
    area: typeof raw.searchArea === 'string' && raw.searchArea ? raw.searchArea : 'Dhaka',
    emailOrPhone: typeof raw.contactValue === 'string' ? raw.contactValue : '',
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString(),
    notifiedAt: typeof raw.notifiedAt === 'string' ? raw.notifiedAt : undefined,
    notifiedPharmacyId: typeof raw.notifiedPharmacyId === 'string' ? raw.notifiedPharmacyId : undefined,
    notifiedPharmacyName: typeof raw.notifiedPharmacyName === 'string' ? raw.notifiedPharmacyName : undefined,
    status: raw.notifiedAt ? 'notified' : raw.active === false ? 'cancelled' : 'active',
  };
}

export const alertService = {
  /**
   * Subscribe to a restock/availability notification
   */
  async subscribeAlert(params: {
    medicineId?: string;
    medicineName: string;
    genericName?: string;
    strength?: string;
    area: string;
    emailOrPhone: string;
  }): Promise<StockAlertSubscription> {
    const trimmedMedicine = params.medicineName.trim();
    const trimmedContact = params.emailOrPhone.trim();
    const trimmedArea = params.area.trim();

    if (!trimmedMedicine) {
      throw new Error('Medicine name is required to subscribe for alerts.');
    }
    if (!trimmedContact) {
      throw new Error('Please provide an email or phone number to receive alerts.');
    }
    if (trimmedContact.length < 5) {
      throw new Error('Please enter a valid email or phone number.');
    }

    if (!isMockApiEnabled() && hasAuthToken() && params.medicineId) {
      const contactMethod = trimmedContact.includes('@') ? 'email' : 'phone';
      try {
        const res = await api.post('/v1/subscriptions', {
          medicineId: params.medicineId,
          contactMethod,
          contactValue: trimmedContact,
          searchArea: trimmedArea || 'Dhaka',
        });
        if (res.data?.data) {
          const subscription = normalizeServerSubscription(res.data.data);
          try {
            const existing = this.getStoredAlerts();
            existing.unshift(subscription);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(existing));
          } catch {
            // ignore cache error
          }
          return subscription;
        }
      } catch (err: unknown) {
        const serverMsg = axios.isAxiosError(err) ? err.response?.data?.error?.message : undefined;
        if (axios.isAxiosError(err) && err.response && serverMsg) {
          throw new Error(String(serverMsg), { cause: err });
        }
        throw new Error('Unable to subscribe to restock alerts right now.', { cause: err });
      }
    }

    const existingList = this.getStoredAlerts();
    if (
      existingList.some(
        (a) =>
          a.status === 'active' &&
          a.medicineName.toLowerCase() === trimmedMedicine.toLowerCase() &&
          a.emailOrPhone.toLowerCase() === trimmedContact.toLowerCase()
      )
    ) {
      throw new Error('You already have an active restock alert for this medicine.');
    }
    const subscription: StockAlertSubscription = {
      id: `alert_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      medicineId: params.medicineId,
      medicineName: trimmedMedicine,
      genericName: params.genericName?.trim(),
      strength: params.strength?.trim(),
      area: trimmedArea || 'Dhaka',
      emailOrPhone: trimmedContact,
      createdAt: new Date().toISOString(),
      status: 'active',
    };

    try {
      existingList.unshift(subscription);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(existingList));
    } catch (e) {
      console.warn('Unable to persist stock alert to storage:', e);
    }

    return subscription;
  },

  async getMyAlerts(): Promise<StockAlertSubscription[]> {
    if (!isMockApiEnabled() && hasAuthToken()) {
      try {
        const res = await api.get('/v1/subscriptions/me');
        const list = Array.isArray(res.data?.data) ? res.data.data : [];
        return list.map(normalizeServerSubscription);
      } catch {
        // Fallback
      }
    }
    return this.getStoredAlerts();
  },

  /**
   * Get all active alerts (sync helper)
   */
  getStoredAlerts(): StockAlertSubscription[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },

  /**
   * Cancel an alert
   */
  async cancelAlert(alertId: string): Promise<StockAlertSubscription> {
    if (!isMockApiEnabled() && hasAuthToken() && !alertId.startsWith('alert_')) {
      try {
        const res = await api.patch(`/v1/subscriptions/${encodeURIComponent(alertId)}/cancel`);
        if (res.data?.data) {
          return normalizeServerSubscription(res.data.data);
        }
      } catch (err: unknown) {
        const serverMsg = axios.isAxiosError(err) ? err.response?.data?.error?.message : undefined;
        if (axios.isAxiosError(err) && err.response && err.response.status !== 404 && serverMsg) {
          throw new Error(String(serverMsg), { cause: err });
        }
      }
    }

    const list = this.getStoredAlerts();
    const target = list.find((a) => a.id === alertId);
    if (!target) {
      throw new Error(`Alert subscription ${alertId} not found.`);
    }

    target.status = 'cancelled';
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    return target;
  },
};
