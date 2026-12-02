// backend/src/services/savedMedicineService.ts
import { SavedMedicine } from '../models/SavedMedicine';
import { isDatabaseConnected } from '../config/database';
import { assertDatabaseAvailable } from '../config/database';

export interface SaveMedicineDTO {
  medicineId: string;
  medicineName: string;
  genericName?: string;
  strength?: string;
  form?: string;
}

export interface SavedMedicineDTO {
  id: string;
  customerId: string;
  medicineId: string;
  medicineName: string;
  genericName: string;
  strength: string;
  form: string;
  createdAt: string;
}

const inMemorySavedMedicines = new Map<string, SavedMedicineDTO[]>();

function useInMemoryFallback(): boolean {
  return (
    !isDatabaseConnected() &&
    process.env.NODE_ENV !== 'test' &&
    !process.env.JEST_WORKER_ID
  );
}

export function clearInMemorySavedMedicines(): void {
  inMemorySavedMedicines.clear();
}

export class SavedMedicineService {
  async getSavedMedicines(customerId: string): Promise<SavedMedicineDTO[]> {
    assertDatabaseAvailable();

    if (useInMemoryFallback()) {
      return [...(inMemorySavedMedicines.get(customerId) || [])];
    }

    const docs = await SavedMedicine.find({ customerId })
      .sort({ createdAt: -1 })
      .lean();

    return docs.map((d: any) => ({
      id: String(d._id),
      customerId: String(d.customerId),
      medicineId: String(d.medicineId),
      medicineName: d.medicineName,
      genericName: d.genericName || '',
      strength: d.strength || '',
      form: d.form || '',
      createdAt: new Date(d.createdAt).toISOString(),
    }));
  }

  async saveMedicine(customerId: string, data: SaveMedicineDTO): Promise<SavedMedicineDTO> {
    assertDatabaseAvailable();
    const medicineId = String(data.medicineId || '').trim();
    const medicineName = String(data.medicineName || '').trim();

    if (!medicineId || !medicineName) {
      const err = new Error('medicineId and medicineName are required.');
      (err as any).status = 400;
      throw err;
    }

    if (useInMemoryFallback()) {
      const list = inMemorySavedMedicines.get(customerId) || [];
      if (list.some((item) => item.medicineId === medicineId)) {
        const err = new Error('This medicine is already in your saved list.');
        (err as any).status = 409;
        throw err;
      }

      const record: SavedMedicineDTO = {
        id: `sav_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        customerId,
        medicineId,
        medicineName,
        genericName: (data.genericName || '').trim(),
        strength: (data.strength || '').trim(),
        form: (data.form || '').trim(),
        createdAt: new Date().toISOString(),
      };
      inMemorySavedMedicines.set(customerId, [record, ...list]);
      return record;
    }

    const existing = await SavedMedicine.findOne({ customerId, medicineId }).lean();
    if (existing) {
      const err = new Error('This medicine is already in your saved list.');
      (err as any).status = 409;
      throw err;
    }

    const created = await SavedMedicine.create({
      customerId,
      medicineId,
      medicineName,
      genericName: (data.genericName || '').trim(),
      strength: (data.strength || '').trim(),
      form: (data.form || '').trim(),
    });

    return {
      id: String(created._id),
      customerId: String(created.customerId),
      medicineId: String(created.medicineId),
      medicineName: created.medicineName,
      genericName: created.genericName || '',
      strength: created.strength || '',
      form: created.form || '',
      createdAt: new Date(created.createdAt).toISOString(),
    };
  }

  async removeSavedMedicine(customerId: string, medicineId: string): Promise<void> {
    assertDatabaseAvailable();
    const target = String(medicineId || '').trim();
    if (!target) {
      const err = new Error('medicineId is required.');
      (err as any).status = 400;
      throw err;
    }

    if (useInMemoryFallback()) {
      const list = inMemorySavedMedicines.get(customerId) || [];
      const next = list.filter((item) => item.medicineId !== target && item.id !== target);
      if (next.length === list.length) {
        const err = new Error('Saved medicine not found.');
        (err as any).status = 404;
        throw err;
      }
      inMemorySavedMedicines.set(customerId, next);
      return;
    }

    const deleted = await SavedMedicine.findOneAndDelete({
      customerId,
      $or: [{ medicineId: target }, ...(target.match(/^[0-9a-fA-F]{24}$/) ? [{ _id: target }] : [])],
    });
    if (!deleted) {
      const err = new Error('Saved medicine not found.');
      (err as any).status = 404;
      throw err;
    }
  }
}

export const savedMedicineService = new SavedMedicineService();
