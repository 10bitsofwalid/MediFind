// backend/src/services/medicineService.ts
import { Medicine, IMedicine } from '../models/Medicine';
import { assertDatabaseAvailable } from '../config/database';
import { escapeRegex, execQuery } from '../utils/queryHelpers';

export interface MedicineQueryFilters {
  query?: string;
  strength?: string;
  dosageForm?: string;
  limit?: number;
}

export class MedicineCatalogueService {
  /**
   * Deterministic search matching tokens across brandName and genericName
   * Only active curated catalogue items are returned.
   */
  async searchMedicines(filters: MedicineQueryFilters): Promise<IMedicine[]> {
    assertDatabaseAvailable();
    const filterObj: Record<string, any> = { active: true };

    if (filters.strength && filters.strength.trim()) {
      filterObj.strength = new RegExp(escapeRegex(filters.strength.trim()), 'i');
    }

    if (filters.dosageForm && filters.dosageForm.trim()) {
      filterObj.dosageForm = new RegExp(escapeRegex(filters.dosageForm.trim()), 'i');
    }

    if (filters.query && filters.query.trim()) {
      const tokens = filters.query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length > 0);

      // Deterministic multi-token matching: each token must match brandName, genericName, or strength
      const tokenConditions = tokens.map((token) => {
        const escaped = escapeRegex(token);
        return {
          $or: [
            { brandName: { $regex: escaped, $options: 'i' } },
            { genericName: { $regex: escaped, $options: 'i' } },
            { strength: { $regex: escaped, $options: 'i' } },
          ],
        };
      });

      filterObj.$and = tokenConditions;
    }

    const limit = Math.min(Math.max(filters.limit || 50, 1), 100);
    return execQuery<IMedicine[]>(
      Medicine.find(filterObj).limit(limit).sort({ brandName: 1 }),
      { lean: true }
    );
  }

  /**
   * Get medicine detail by ID with curated generic equivalents (informational only)
   */
  async getMedicineById(id: string): Promise<{
    medicine: IMedicine;
    sameGenericAlternatives: IMedicine[];
  } | null> {
    assertDatabaseAvailable();
    const medicine = await execQuery<IMedicine | null>(
      Medicine.findOne({ _id: id, active: true }),
      { lean: true }
    );
    if (!medicine) return null;

    // Retrieve other brands with identical genericName (informational only, not medical substitution advice)
    const alternatives = await execQuery<IMedicine[]>(
      Medicine.find({
        genericName: medicine.genericName,
        _id: { $ne: medicine._id },
        active: true,
      })
        .limit(6)
        .sort({ brandName: 1 }),
      { lean: true }
    );

    return {
      medicine,
      sameGenericAlternatives: alternatives,
    };
  }
}

export const medicineService = new MedicineCatalogueService();
