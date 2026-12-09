// frontend/src/features/customer/services/customerAccountService.ts
import { api } from '../../../services/api';
import { isMockApiEnabled } from '../../../services/pharmacyService';

export interface SavedMedicineItem {
  id: string;
  customerId: string;
  medicineId: string;
  medicineName: string;
  genericName: string;
  strength: string;
  form: string;
  createdAt: string;
}

export interface SearchHistoryItem {
  id: string;
  customerId: string;
  query: string;
  area: string;
  medicineId: string;
  searchedAt: string;
}

export interface CustomerPrivacyRequest {
  id: string;
  requestType: 'data_export' | 'account_deletion' | 'data_correction';
  status: 'pending' | 'under_review' | 'approved_for_retention' | 'completed' | 'rejected';
  notes?: string;
  reviewNotes?: string;
  submittedAt: string;
  reviewedAt?: string;
}

function getCurrentCustomerId(): string {
  if (typeof localStorage === 'undefined') return 'guest';
  try {
    const raw = localStorage.getItem('user');
    if (raw) {
      const parsed = JSON.parse(raw) as { id?: string; _id?: string };
      const id = parsed?.id || parsed?._id;
      if (typeof id === 'string' && id.trim()) return id.trim();
    }
  } catch {
    // ignore invalid stored user
  }
  return 'guest';
}

function readMockList<T>(key: string): T[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeMockList<T>(key: string, items: T[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export const customerAccountService = {
  // Saved Medicines
  async getSavedMedicines(): Promise<SavedMedicineItem[]> {
    if (isMockApiEnabled()) {
      const customerId = getCurrentCustomerId();
      return readMockList<SavedMedicineItem>(`medifind_mock_saved_medicines_${customerId}`);
    }
    const res = await api.get('/v1/saved-medicines');
    return Array.isArray(res.data?.data) ? res.data.data : [];
  },

  async saveMedicine(payload: {
    medicineId: string;
    medicineName: string;
    genericName?: string;
    strength?: string;
    form?: string;
  }): Promise<SavedMedicineItem> {
    if (isMockApiEnabled()) {
      const customerId = getCurrentCustomerId();
      const key = `medifind_mock_saved_medicines_${customerId}`;
      const existing = readMockList<SavedMedicineItem>(key);
      const found = existing.find((item) => item.medicineId === payload.medicineId);
      if (found) return found;
      const created: SavedMedicineItem = {
        id: `saved_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        customerId,
        medicineId: payload.medicineId,
        medicineName: payload.medicineName,
        genericName: payload.genericName || '',
        strength: payload.strength || '',
        form: payload.form || '',
        createdAt: new Date().toISOString(),
      };
      writeMockList(key, [created, ...existing]);
      return created;
    }
    const res = await api.post('/v1/saved-medicines', payload);
    return res.data?.data;
  },

  async removeSavedMedicine(medicineId: string): Promise<void> {
    if (isMockApiEnabled()) {
      const customerId = getCurrentCustomerId();
      const key = `medifind_mock_saved_medicines_${customerId}`;
      const existing = readMockList<SavedMedicineItem>(key);
      writeMockList(
        key,
        existing.filter((item) => item.medicineId !== medicineId)
      );
      return;
    }
    await api.delete(`/v1/saved-medicines/${encodeURIComponent(medicineId)}`);
  },

  // Search History
  async getSearchHistory(limit = 15): Promise<SearchHistoryItem[]> {
    if (isMockApiEnabled()) {
      const customerId = getCurrentCustomerId();
      return readMockList<SearchHistoryItem>(`medifind_mock_search_history_${customerId}`).slice(
        0,
        limit
      );
    }
    const res = await api.get('/v1/search-history', { params: { limit } });
    return Array.isArray(res.data?.data) ? res.data.data : [];
  },

  async recordSearch(payload: {
    query: string;
    area?: string;
    medicineId?: string;
  }): Promise<SearchHistoryItem | null> {
    if (!payload.query.trim()) return null;
    if (isMockApiEnabled()) {
      const customerId = getCurrentCustomerId();
      const key = `medifind_mock_search_history_${customerId}`;
      const existing = readMockList<SearchHistoryItem>(key);
      const entry: SearchHistoryItem = {
        id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        customerId,
        query: payload.query.trim(),
        area: payload.area?.trim() || '',
        medicineId: payload.medicineId || '',
        searchedAt: new Date().toISOString(),
      };
      const deduped = existing.filter(
        (item) => !(item.query.toLowerCase() === entry.query.toLowerCase() && item.area === entry.area)
      );
      writeMockList(key, [entry, ...deduped].slice(0, 30));
      return entry;
    }
    const res = await api.post('/v1/search-history', payload);
    return res.data?.data || null;
  },

  async deleteSearchEntry(id: string): Promise<void> {
    if (isMockApiEnabled()) {
      const customerId = getCurrentCustomerId();
      const key = `medifind_mock_search_history_${customerId}`;
      const existing = readMockList<SearchHistoryItem>(key);
      writeMockList(
        key,
        existing.filter((item) => item.id !== id)
      );
      return;
    }
    await api.delete(`/v1/search-history/${encodeURIComponent(id)}`);
  },

  async clearSearchHistory(): Promise<void> {
    if (isMockApiEnabled()) {
      const customerId = getCurrentCustomerId();
      writeMockList(`medifind_mock_search_history_${customerId}`, []);
      return;
    }
    await api.delete('/v1/search-history');
  },

  // Privacy & Data Requests
  async getMyPrivacyRequests(): Promise<CustomerPrivacyRequest[]> {
    if (isMockApiEnabled()) {
      const customerId = getCurrentCustomerId();
      return readMockList<CustomerPrivacyRequest>(`medifind_mock_privacy_requests_${customerId}`);
    }
    const res = await api.get('/v1/users/me/privacy-requests');
    return Array.isArray(res.data?.data) ? res.data.data : [];
  },

  async submitPrivacyRequest(payload: {
    requestType: 'data_export' | 'account_deletion' | 'data_correction';
    notes?: string;
  }): Promise<CustomerPrivacyRequest> {
    if (isMockApiEnabled()) {
      const customerId = getCurrentCustomerId();
      const key = `medifind_mock_privacy_requests_${customerId}`;
      const existing = readMockList<CustomerPrivacyRequest>(key);
      const created: CustomerPrivacyRequest = {
        id: `priv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        requestType: payload.requestType,
        status: 'pending',
        notes: payload.notes,
        submittedAt: new Date().toISOString(),
      };
      writeMockList(key, [created, ...existing]);
      return created;
    }
    const res = await api.post('/v1/users/me/privacy-requests', payload);
    return res.data?.data;
  },
};
