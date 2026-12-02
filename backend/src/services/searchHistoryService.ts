// backend/src/services/searchHistoryService.ts
import { SearchHistory } from '../models/SearchHistory';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';

export interface RecordSearchDTO {
  query: string;
  area?: string;
  medicineId?: string;
}

export interface SearchHistoryDTO {
  id: string;
  customerId: string;
  query: string;
  area: string;
  medicineId: string;
  searchedAt: string;
}

const inMemorySearchHistory = new Map<string, SearchHistoryDTO[]>();

function useInMemoryFallback(): boolean {
  return (
    !isDatabaseConnected() &&
    process.env.NODE_ENV !== 'test' &&
    !process.env.JEST_WORKER_ID
  );
}

export function clearInMemorySearchHistory(): void {
  inMemorySearchHistory.clear();
}

export class SearchHistoryService {
  async getHistory(customerId: string, limit = 20): Promise<SearchHistoryDTO[]> {
    assertDatabaseAvailable();
    const safeLimit = Math.max(1, Math.min(limit, 50));

    if (useInMemoryFallback()) {
      return (inMemorySearchHistory.get(customerId) || []).slice(0, safeLimit);
    }

    const docs = await SearchHistory.find({ customerId })
      .sort({ searchedAt: -1 })
      .limit(safeLimit)
      .lean();

    return docs.map((d: any) => ({
      id: String(d._id),
      customerId: String(d.customerId),
      query: d.query,
      area: d.area || '',
      medicineId: d.medicineId || '',
      searchedAt: new Date(d.searchedAt).toISOString(),
    }));
  }

  async recordSearch(customerId: string, data: RecordSearchDTO): Promise<SearchHistoryDTO> {
    assertDatabaseAvailable();
    const query = String(data.query || '').trim();
    if (!query) {
      const err = new Error('Search query is required.');
      (err as any).status = 400;
      throw err;
    }

    const area = String(data.area || '').trim();
    const medicineId = String(data.medicineId || '').trim();

    if (useInMemoryFallback()) {
      const list = inMemorySearchHistory.get(customerId) || [];
      const filtered = list.filter(
        (item) => !(item.query.toLowerCase() === query.toLowerCase() && item.area.toLowerCase() === area.toLowerCase())
      );
      const entry: SearchHistoryDTO = {
        id: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        customerId,
        query,
        area,
        medicineId,
        searchedAt: new Date().toISOString(),
      };
      inMemorySearchHistory.set(customerId, [entry, ...filtered].slice(0, 50));
      return entry;
    }

    // Deduplicate identical query+area by updating timestamp
    const existing = await SearchHistory.findOne({
      customerId,
      query: new RegExp(`^${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
      area,
    });
    if (existing) {
      existing.searchedAt = new Date();
      if (medicineId) existing.medicineId = medicineId;
      await existing.save();
      return {
        id: String(existing._id),
        customerId: String(existing.customerId),
        query: existing.query,
        area: existing.area || '',
        medicineId: existing.medicineId || '',
        searchedAt: existing.searchedAt.toISOString(),
      };
    }

    const created = await SearchHistory.create({
      customerId,
      query,
      area,
      medicineId,
      searchedAt: new Date(),
    });

    return {
      id: String(created._id),
      customerId: String(created.customerId),
      query: created.query,
      area: created.area || '',
      medicineId: created.medicineId || '',
      searchedAt: created.searchedAt.toISOString(),
    };
  }

  async deleteEntry(customerId: string, entryId: string): Promise<void> {
    assertDatabaseAvailable();
    if (useInMemoryFallback()) {
      const list = inMemorySearchHistory.get(customerId) || [];
      inMemorySearchHistory.set(
        customerId,
        list.filter((item) => item.id !== entryId)
      );
      return;
    }

    await SearchHistory.findOneAndDelete({ _id: entryId, customerId });
  }

  async clearHistory(customerId: string): Promise<void> {
    assertDatabaseAvailable();
    if (useInMemoryFallback()) {
      inMemorySearchHistory.delete(customerId);
      return;
    }

    await SearchHistory.deleteMany({ customerId });
  }
}

export const searchHistoryService = new SearchHistoryService();
