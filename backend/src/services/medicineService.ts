// backend/src/services/medicineService.ts
import { Types } from 'mongoose';
import { Medicine, IMedicine } from '../models/Medicine';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';
import { isFailClosedEnvironment } from '../config/env';
import { escapeRegex, execQuery } from '../utils/queryHelpers';
import { ApplicationError } from '../utils/errors';
import { getInMemoryMedicinesStore } from './stockService';
import type { ValidatedMedicineCreate } from '../validators/adminValidators';

export interface AdminMedicineView {
  id: string;
  name: string;
  brandName: string;
  genericName: string;
  form: string;
  dosageForm: string;
  strength: string;
  manufacturer?: string;
  category?: string;
  description?: string;
  prescriptionRequired: boolean;
  source: string;
  active: boolean;
  isDemo?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

function formatMedicineView(doc: any): AdminMedicineView {
  const id = String(doc.id || doc._id);
  const name = String(doc.name || doc.brandName || '');
  const form = String(doc.form || doc.dosageForm || '');
  return {
    id,
    name,
    brandName: String(doc.brandName || name),
    genericName: String(doc.genericName || ''),
    form,
    dosageForm: String(doc.dosageForm || form),
    strength: String(doc.strength || ''),
    manufacturer: doc.manufacturer || undefined,
    category: doc.category || undefined,
    description: doc.description || undefined,
    prescriptionRequired: Boolean(doc.prescriptionRequired),
    source: String(doc.source || 'admin_curated'),
    active: doc.active !== false,
    ...(doc.isSynthetic || doc.isDemoData ? { isDemo: true } : {}),
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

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
    const useDevFallback =
      !isDatabaseConnected() &&
      !isFailClosedEnvironment() &&
      process.env.NODE_ENV !== 'test' &&
      !process.env.JEST_WORKER_ID;

    if (useDevFallback) {
      const store = getInMemoryMedicinesStore();
      let items = Array.from(store.values()).filter((m: any) => m.active !== false);
      if (filters.strength && filters.strength.trim()) {
        const s = filters.strength.trim().toLowerCase();
        items = items.filter((m: any) => String(m.strength || '').toLowerCase().includes(s));
      }
      if (filters.dosageForm && filters.dosageForm.trim()) {
        const df = filters.dosageForm.trim().toLowerCase();
        items = items.filter((m: any) =>
          String(m.dosageForm || m.form || '').toLowerCase().includes(df)
        );
      }
      if (filters.query && filters.query.trim()) {
        const tokens = filters.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        items = items.filter((m: any) => {
          const text = `${m.brandName || ''} ${m.name || ''} ${m.genericName || ''} ${m.strength || ''}`.toLowerCase();
          return tokens.every((t) => text.includes(t));
        });
      }
      const limit = Math.min(Math.max(filters.limit || 50, 1), 100);
      return items.slice(0, limit);
    }

    const filterObj: Record<string, any> = { active: true };

    if (filters.strength && filters.strength.trim()) {
      filterObj.strength = new RegExp(escapeRegex(filters.strength.trim()), 'i');
    }

    if (filters.dosageForm && filters.dosageForm.trim()) {
      const rx = new RegExp(escapeRegex(filters.dosageForm.trim()), 'i');
      filterObj.$and = [
        ...(Array.isArray(filterObj.$and) ? filterObj.$and : []),
        { $or: [{ dosageForm: rx }, { form: rx }] },
      ];
    }

    if (filters.query && filters.query.trim()) {
      const tokens = filters.query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length > 0);

      // Deterministic multi-token matching: each token must match brandName, name, genericName, or strength
      const tokenConditions = tokens.map((token) => {
        const escaped = escapeRegex(token);
        return {
          $or: [
            { brandName: { $regex: escaped, $options: 'i' } },
            { name: { $regex: escaped, $options: 'i' } },
            { genericName: { $regex: escaped, $options: 'i' } },
            { strength: { $regex: escaped, $options: 'i' } },
          ],
        };
      });

      filterObj.$and = [
        ...(Array.isArray(filterObj.$and) ? filterObj.$and : []),
        ...tokenConditions,
      ];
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
    const useDevFallback =
      !isDatabaseConnected() &&
      !isFailClosedEnvironment() &&
      process.env.NODE_ENV !== 'test' &&
      !process.env.JEST_WORKER_ID;

    if (useDevFallback) {
      const store = getInMemoryMedicinesStore();
      const target = store.get(id) || Array.from(store.values()).find((m: any) => String(m.id || m._id) === id);
      if (!target || target.active === false) return null;
      const alternatives = Array.from(store.values())
        .filter((m: any) => m.active !== false && m.genericName === target.genericName && String(m.id || m._id) !== String(target.id || target._id))
        .slice(0, 6);
      return { medicine: target, sameGenericAlternatives: alternatives };
    }

    const findQuery = isDatabaseConnected()
      ? {
          active: true,
          $or: [
            { id },
            ...(Types.ObjectId.isValid(id) ? [{ _id: new Types.ObjectId(id) }] : []),
          ],
        }
      : { _id: id, active: true };

    const medicine = await execQuery<IMedicine | null>(
      Medicine.findOne(findQuery),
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

  /**
   * Lists curated catalogue medicines for Admin management (includes both active and deactivated items).
   */
  async listAdminMedicines(filters: {
    query?: string;
    active?: string;
    source?: string;
    page?: number;
    limit?: number;
  } = {}): Promise<{
    items: AdminMedicineView[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    assertDatabaseAvailable();
    const page = Math.max(1, filters.page || 1);
    const limit = Math.min(100, Math.max(1, filters.limit || 50));
    const skip = (page - 1) * limit;

    if (isDatabaseConnected()) {
      const query: Record<string, unknown> = {};
      if (filters.active === 'true') query.active = true;
      else if (filters.active === 'false') query.active = false;

      if (filters.source && filters.source !== 'all') {
        query.source = filters.source.trim().toLowerCase();
      }
      if (filters.query && filters.query.trim()) {
        const rx = new RegExp(escapeRegex(filters.query.trim()), 'i');
        query.$or = [
          { name: rx },
          { brandName: rx },
          { genericName: rx },
          { strength: rx },
          { manufacturer: rx },
        ];
      }

      const [docs, total] = await Promise.all([
        Medicine.find(query).sort({ brandName: 1, name: 1 }).skip(skip).limit(limit).lean(),
        Medicine.countDocuments(query),
      ]);

      return {
        items: docs.map(formatMedicineView),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      };
    }

    if (isFailClosedEnvironment()) {
      assertDatabaseAvailable();
    }

    const store = getInMemoryMedicinesStore();
    let items = Array.from(store.values()).map(formatMedicineView);

    if (filters.active === 'true') {
      items = items.filter((m) => m.active === true);
    } else if (filters.active === 'false') {
      items = items.filter((m) => m.active === false);
    }

    if (filters.source && filters.source !== 'all') {
      const targetSource = filters.source.trim().toLowerCase();
      items = items.filter((m) => m.source.toLowerCase() === targetSource);
    }

    if (filters.query && filters.query.trim()) {
      const q = filters.query.trim().toLowerCase();
      items = items.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.genericName.toLowerCase().includes(q) ||
          m.strength.toLowerCase().includes(q) ||
          (m.manufacturer && m.manufacturer.toLowerCase().includes(q))
      );
    }

    items.sort((a, b) => a.name.localeCompare(b.name));
    const total = items.length;
    return {
      items: items.slice(skip, skip + limit),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  /**
   * Creates a new curated medicine catalogue entry.
   */
  async createAdminMedicine(payload: ValidatedMedicineCreate): Promise<AdminMedicineView> {
    assertDatabaseAvailable();
    const now = new Date();

    if (isDatabaseConnected()) {
      const doc = await Medicine.create({
        name: payload.name,
        brandName: payload.brandName,
        genericName: payload.genericName,
        form: payload.form,
        dosageForm: payload.dosageForm,
        strength: payload.strength,
        manufacturer: payload.manufacturer,
        category: payload.category,
        description: payload.description,
        prescriptionRequired: payload.prescriptionRequired,
        source: payload.source,
        active: payload.active,
      });
      return formatMedicineView(doc);
    }

    if (isFailClosedEnvironment()) {
      assertDatabaseAvailable();
    }

    const store = getInMemoryMedicinesStore();
    const id = `med_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const record: AdminMedicineView = {
      id,
      name: payload.name,
      brandName: payload.brandName,
      genericName: payload.genericName,
      form: payload.form,
      dosageForm: payload.dosageForm,
      strength: payload.strength,
      manufacturer: payload.manufacturer,
      category: payload.category,
      description: payload.description,
      prescriptionRequired: payload.prescriptionRequired,
      source: payload.source,
      active: payload.active,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    store.set(id, record);
    return record;
  }

  /**
   * Updates an existing curated medicine catalogue entry.
   */
  async updateAdminMedicine(
    medicineId: string,
    payload: Partial<ValidatedMedicineCreate>
  ): Promise<AdminMedicineView> {
    assertDatabaseAvailable();
    const targetId = String(medicineId).trim();

    if (isDatabaseConnected()) {
      const query = Types.ObjectId.isValid(targetId)
        ? { $or: [{ _id: new Types.ObjectId(targetId) }, { id: targetId }] }
        : { id: targetId };
      const doc = await Medicine.findOneAndUpdate(
        query,
        { $set: payload },
        { new: true, runValidators: true }
      );
      if (!doc) {
        throw new ApplicationError('Medicine record not found.', 'NOT_FOUND', 404);
      }
      return formatMedicineView(doc);
    }

    if (isFailClosedEnvironment()) {
      assertDatabaseAvailable();
    }

    const store = getInMemoryMedicinesStore();
    const existing = store.get(targetId);
    if (!existing) {
      throw new ApplicationError('Medicine record not found.', 'NOT_FOUND', 404);
    }

    const updated = {
      ...existing,
      ...payload,
      updatedAt: new Date().toISOString(),
    };
    store.set(targetId, updated);
    return formatMedicineView(updated);
  }

  /**
   * Soft-activates or soft-deactivates a curated medicine without deleting it,
   * preserving historical stock and reservation references.
   */
  async setAdminMedicineActiveState(
    medicineId: string,
    active: boolean
  ): Promise<AdminMedicineView> {
    return this.updateAdminMedicine(medicineId, { active });
  }
}

export const medicineService = new MedicineCatalogueService();
