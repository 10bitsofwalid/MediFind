// frontend/src/features/customer/services/alertService.ts
// Service for subscribing to medicine restock/availability alerts
import { api } from '../../../services/api';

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

function normalizeServerSubscription(raw: any): StockAlertSubscription {
  return {
    id: String(raw._id || raw.id),
    medicineId: raw.medicineId ? String(raw.medicineId) : undefined,
    medicineName: raw.medicineName || 'Medicine',
    area: raw.searchArea || 'Dhaka',
    emailOrPhone: raw.contactValue || '',
    createdAt: raw.createdAt || new Date().toISOString(),
    notifiedAt: raw.notifiedAt,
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

    if (hasAuthToken() && params.medicineId) {
      const contactMethod = trimmedContact.includes('@') ? 'email' : 'phone';
      try {
        const res = await api.post('/v1/subscriptions', {
          medicineId: params.medicineId,
          contactMethod,
          contactValue: trimmedContact,
          searchArea: trimmedArea || 'Dhaka',
        });
        if (res.data?.data) {
          return normalizeServerSubscription(res.data.data);
        }
      } catch (err: any) {
        const serverMsg = err?.response?.data?.error?.message;
        if (err?.response && serverMsg) {
          throw new Error(serverMsg);
        }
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
    if (hasAuthToken()) {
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
    if (hasAuthToken() && !alertId.startsWith('alert_')) {
      try {
        const res = await api.patch(`/v1/subscriptions/${encodeURIComponent(alertId)}/cancel`);
        if (res.data?.data) {
          return normalizeServerSubscription(res.data.data);
        }
      } catch (err: any) {
        const serverMsg = err?.response?.data?.error?.message;
        if (err?.response && err.response.status !== 404 && serverMsg) {
          throw new Error(serverMsg);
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
