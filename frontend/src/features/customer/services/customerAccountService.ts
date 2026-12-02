// frontend/src/features/customer/services/customerAccountService.ts
import { api } from '../../../services/api';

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

export const customerAccountService = {
  // Saved Medicines
  async getSavedMedicines(): Promise<SavedMedicineItem[]> {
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
    const res = await api.post('/v1/saved-medicines', payload);
    return res.data?.data;
  },

  async removeSavedMedicine(medicineId: string): Promise<void> {
    await api.delete(`/v1/saved-medicines/${encodeURIComponent(medicineId)}`);
  },

  // Search History
  async getSearchHistory(limit = 15): Promise<SearchHistoryItem[]> {
    const res = await api.get('/v1/search-history', { params: { limit } });
    return Array.isArray(res.data?.data) ? res.data.data : [];
  },

  async recordSearch(payload: {
    query: string;
    area?: string;
    medicineId?: string;
  }): Promise<SearchHistoryItem | null> {
    if (!payload.query.trim()) return null;
    const res = await api.post('/v1/search-history', payload);
    return res.data?.data || null;
  },

  async deleteSearchEntry(id: string): Promise<void> {
    await api.delete(`/v1/search-history/${encodeURIComponent(id)}`);
  },

  async clearSearchHistory(): Promise<void> {
    await api.delete('/v1/search-history');
  },
};
