// backend/src/services/availabilityService.ts
// Merged: Jawad (customer geospatial discovery) + main (pharmacy public availability)
// Exports both AvailabilityService class (Jawad) and standalone functions (main)
import mongoose, { Types } from 'mongoose';
import { Pharmacy } from '../models/Pharmacy';
import { Stock, IStock } from '../models/Stock';
import { Medicine } from '../models/Medicine';
import { calculateDistanceKm, resolveAreaCoordinates } from '../utils/geoUtils';
import { getPharmacyOpenState } from '../utils/operatingHours';
import { ENV } from '../config/env';
import { findMedicineById, searchCatalogue, getAllInMemoryStocks } from './stockService';
import { getAllInMemoryPharmacies } from './pharmacyService';
import { calculateFreshness } from '../utils/freshness';
import type { StockStatus } from '../types/pharmacy';
import type { Medicine as MedicineType } from '../types/stock';
import { isFailClosedEnvironment } from '../config/env';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';
import { buildSyntheticDisplayMetadata } from '../utils/responseEnvelope';
import { execQuery } from '../utils/queryHelpers';
import { getStaleThresholdHours } from './systemSettingService';

async function resolveStaleThresholdHours(): Promise<number> {
  try {
    return await getStaleThresholdHours();
  } catch {
    return ENV.STALE_HOURS_THRESHOLD;
  }
}

function getEffectiveHoursInput(pharmacy: any): { schedule: any; fallbackText?: string } {
  const hasStructured =
    pharmacy?.structuredHours &&
    typeof pharmacy.structuredHours === 'object' &&
    Object.keys(pharmacy.structuredHours).length > 0;
  return {
    schedule: hasStructured ? pharmacy.structuredHours : pharmacy?.openingHours || '',
    fallbackText: typeof pharmacy?.openingHours === 'string' ? pharmacy.openingHours : undefined,
  };
}

function isConnected(): boolean {
  return isDatabaseConnected();
}

// ============================================================================
// Jawad's customer discovery types & AvailabilityService class
// ============================================================================

export interface NearbyAvailabilityParams {
  medicineId: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  area?: string;
  availability?: string[];
  openNow?: boolean;
  sortBy?: 'distance' | 'freshness' | 'availability';
}

export interface NearbyPharmacyDTO {
  id: string;
  pharmacyId: string;
  pharmacyName: string;
  isVerified: boolean;
  address: string;
  area: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
  stockStatus: 'available' | 'low' | 'out';
  quantity?: number;
  price?: number;
  updatedAt: Date;
  isStale: boolean;
  isOpen: boolean;
  openingHoursText: string;
  phone: string;
  isSynthetic?: boolean;
  isDemoData?: boolean;
  demoSeedBatchId?: string | null;
  seedVersion?: string | null;
  isLiveStock?: boolean;
  dataSource?: 'synthetic_demo' | 'verified_live';
  availabilityLabel?: string;
}

export class AvailabilityService {
  async getNearbyAvailability(
    params: NearbyAvailabilityParams
  ): Promise<{
    medicine: any;
    origin: { lat: number; lng: number; source: 'gps' | 'area_centroid' };
    results: NearbyPharmacyDTO[];
  }> {
    assertDatabaseAvailable();
    if (!mongoose.Types.ObjectId.isValid(params.medicineId)) {
      const err = new Error('Invalid medicine ID format.');
      (err as any).status = 400;
      throw err;
    }

    const medicine = await execQuery<any>(
      Medicine.findOne({ _id: params.medicineId, active: true }),
      {
        select: 'brandName name genericName strength dosageForm form prescriptionRequired active',
        lean: true,
      }
    );

    if (!medicine) {
      const err = new Error('Medicine not found or inactive in catalogue.');
      (err as any).status = 404;
      throw err;
    }

    let originLat: number;
    let originLng: number;
    let originSource: 'gps' | 'area_centroid';

    if (
      typeof params.lat === 'number' && !isNaN(params.lat) &&
      typeof params.lng === 'number' && !isNaN(params.lng) &&
      (params.lat !== 0 || params.lng !== 0)
    ) {
      originLat = params.lat;
      originLng = params.lng;
      originSource = 'gps';
    } else {
      const resolved = resolveAreaCoordinates(params.area);
      originLat = resolved.lat;
      originLng = resolved.lng;
      originSource = 'area_centroid';
    }

    const searchRadiusKm = params.radiusKm || ENV.DEFAULT_SEARCH_RADIUS_KM;

    const verifiedPharmacies = await execQuery<any[]>(
      Pharmacy.find({
        verificationStatus: 'Verified',
        status: { $ne: 'suspended' },
        location: {
          $geoWithin: {
            $centerSphere: [[originLng, originLat], searchRadiusKm / 6371],
          },
        },
      }),
      {
        select:
          'name address area phone location latitude longitude openingHours structuredHours verificationStatus status updatedAt isSynthetic isDemoData demoSeedBatchId seedVersion',
        lean: true,
      }
    );

    if (verifiedPharmacies.length === 0) {
      return {
        medicine,
        origin: { lat: originLat, lng: originLng, source: originSource },
        results: [],
      };
    }

    const pharmacyIds = verifiedPharmacies.map((p) => p._id);
    const stockRecords = await execQuery<IStock[]>(
      Stock.find({
        medicineId: medicine._id,
        pharmacyId: { $in: pharmacyIds },
      }),
      {
        select:
          'pharmacyId medicineId stockStatus status quantity price updatedAt isSynthetic isDemoData demoSeedBatchId seedVersion',
        lean: true,
      }
    );

    const stockMap = new Map<string, IStock>();
    stockRecords.forEach((s) => { stockMap.set(s.pharmacyId.toString(), s); });

    const now = new Date();
    const staleThresholdHours = await resolveStaleThresholdHours();
    const staleThresholdMs = staleThresholdHours * 60 * 60 * 1000;

    let results: NearbyPharmacyDTO[] = verifiedPharmacies
      .map((pharmacy) => {
        const stock = stockMap.get(pharmacy._id.toString());
        const rawStatus = stock ? (stock.stockStatus || stock.status) : 'out';
        const stockStatus = (rawStatus === 'unverified' ? 'out' : rawStatus) as 'available' | 'low' | 'out';
        const quantity = stock ? stock.quantity : 0;
        const updatedAt = stock ? stock.updatedAt : pharmacy.updatedAt;

        const coords = pharmacy.location?.coordinates;
        const pharmLng = coords?.[0] ?? pharmacy.longitude ?? 0;
        const pharmLat = coords?.[1] ?? pharmacy.latitude ?? 0;

        const distance = calculateDistanceKm(originLat, originLng, pharmLat, pharmLng);
        const ageMs = now.getTime() - new Date(updatedAt).getTime();
        const isStale = ageMs >= staleThresholdMs;

        const hoursInput = getEffectiveHoursInput(pharmacy);
        const { isOpen, hoursText } = getPharmacyOpenState(hoursInput.schedule, now, hoursInput.fallbackText);
        const syntheticMeta = buildSyntheticDisplayMetadata({
          isSynthetic: Boolean((pharmacy as any).isSynthetic || (stock as any)?.isSynthetic),
          isDemoData: Boolean((pharmacy as any).isDemoData || (stock as any)?.isDemoData),
          demoSeedBatchId: (stock as any)?.demoSeedBatchId ?? (pharmacy as any).demoSeedBatchId ?? null,
          seedVersion: (stock as any)?.seedVersion ?? (pharmacy as any).seedVersion ?? null,
        });

        return {
          id: `result-${pharmacy._id}`,
          pharmacyId: pharmacy._id.toString(),
          pharmacyName: pharmacy.name,
          isVerified: true,
          address: pharmacy.address,
          area: pharmacy.area || '',
          latitude: pharmLat,
          longitude: pharmLng,
          distanceKm: distance,
          stockStatus,
          quantity,
          price: stock?.price,
          updatedAt,
          isStale,
          isOpen,
          openingHoursText: hoursText,
          phone: pharmacy.phone,
          ...syntheticMeta,
        };
      })
      .filter((item) => item.distanceKm <= searchRadiusKm);

    if (params.availability && params.availability.length > 0) {
      results = results.filter((item) => params.availability!.includes(item.stockStatus));
    }

    if (params.openNow) {
      results = results.filter((item) => item.isOpen);
    }

    if (params.sortBy === 'freshness') {
      results.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    } else if (params.sortBy === 'availability') {
      const rank: Record<string, number> = { available: 1, low: 2, out: 3 };
      results.sort((a, b) => (rank[a.stockStatus] || 4) - (rank[b.stockStatus] || 4));
    } else {
      results.sort((a, b) => a.distanceKm - b.distanceKm);
    }

    return { medicine, origin: { lat: originLat, lng: originLng, source: originSource }, results };
  }

  async getPharmacyStockDetail(pharmacyId: string, medicineId: string): Promise<any> {
    assertDatabaseAvailable();
    if (!mongoose.Types.ObjectId.isValid(pharmacyId) || !mongoose.Types.ObjectId.isValid(medicineId)) {
      const err = new Error('Invalid ID format.');
      (err as any).status = 400;
      throw err;
    }

    const pharmacy = await execQuery<any>(
      Pharmacy.findOne({
        _id: pharmacyId,
        status: { $ne: 'suspended' },
        $or: [{ verificationStatus: 'Verified' }, { status: 'verified' }],
      }),
      {
        select:
          'name address area phone location latitude longitude openingHours structuredHours verificationStatus status updatedAt isSynthetic isDemoData demoSeedBatchId seedVersion',
        lean: true,
      }
    );

    if (!pharmacy) {
      const err = new Error('Verified pharmacy not found.');
      (err as any).status = 404;
      throw err;
    }

    const [medicine, stock] = await Promise.all([
      execQuery<any>(
        Medicine.findOne({ _id: medicineId, active: true }),
        {
          select: 'brandName name genericName strength dosageForm form active isSynthetic isDemoData',
          lean: true,
        }
      ),
      execQuery<any>(
        Stock.findOne({ pharmacyId: pharmacy._id, medicineId }),
        {
          select:
            'stockStatus status quantity price updatedAt isSynthetic isDemoData demoSeedBatchId seedVersion',
          lean: true,
        }
      ),
    ]);
    if (!medicine) {
      const err = new Error('Medicine not found in active catalogue.');
      (err as any).status = 404;
      throw err;
    }
    const now = new Date();
    const staleThresholdHours = await resolveStaleThresholdHours();
    const staleThresholdMs = staleThresholdHours * 60 * 60 * 1000;
    const updatedAt = stock?.updatedAt || pharmacy.updatedAt;
    const isStale = now.getTime() - new Date(updatedAt).getTime() >= staleThresholdMs;

    const hoursInput = getEffectiveHoursInput(pharmacy);
    const { isOpen, hoursText } = getPharmacyOpenState(hoursInput.schedule, now, hoursInput.fallbackText);

    const coords = pharmacy.location?.coordinates;
    const pharmLng = coords?.[0] ?? pharmacy.longitude ?? 0;
    const pharmLat = coords?.[1] ?? pharmacy.latitude ?? 0;
    const syntheticMeta = buildSyntheticDisplayMetadata({
      isSynthetic: Boolean((pharmacy as any).isSynthetic || (stock as any)?.isSynthetic || (medicine as any).isSynthetic),
      isDemoData: Boolean((pharmacy as any).isDemoData || (stock as any)?.isDemoData || (medicine as any).isDemoData),
      demoSeedBatchId: (stock as any)?.demoSeedBatchId ?? (pharmacy as any).demoSeedBatchId ?? null,
      seedVersion: (stock as any)?.seedVersion ?? (pharmacy as any).seedVersion ?? null,
    });

    return {
      ...syntheticMeta,
      pharmacy: {
        id: pharmacy._id,
        name: pharmacy.name,
        isVerified: true,
        address: pharmacy.address,
        area: pharmacy.area || '',
        phone: pharmacy.phone,
        latitude: pharmLat,
        longitude: pharmLng,
        isOpen,
        openingHoursText: hoursText,
        ...syntheticMeta,
      },
      medicine: {
        id: medicine._id,
        brandName: medicine.brandName || medicine.name,
        genericName: medicine.genericName,
        strength: medicine.strength,
        dosageForm: medicine.dosageForm || medicine.form,
        isSynthetic: Boolean((medicine as any).isSynthetic || (medicine as any).isDemoData),
        isDemoData: Boolean((medicine as any).isDemoData || (medicine as any).isSynthetic),
      },
      stock: {
        status: stock?.stockStatus || stock?.status || 'out',
        quantity: stock?.quantity ?? 0,
        price: stock?.price,
        updatedAt,
        isStale,
        ...syntheticMeta,
      },
    };
  }
}

export const availabilityService = new AvailabilityService();

// ============================================================================
// main's standalone functions (used by searchNearbyPharmaciesHandler)
// ============================================================================

function isPharmacy24Hours(pharmacy: any): boolean {
  const structured = pharmacy?.structuredHours;
  if (structured && typeof structured === 'object') {
    const days = Object.values(structured);
    if (days.length > 0 && days.every((d: any) => d && d.isOpen && d.is24Hours)) {
      return true;
    }
  }
  const hoursText = typeof pharmacy?.openingHours === 'string' ? pharmacy.openingHours : '';
  return /24\s*\/\s*7|24\s*hours|00:00\s*-\s*23:59/i.test(hoursText);
}

export interface CustomerAvailabilitySearchParams {
  query?: string;
  medicineId?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  availability?: string;
  openNow?: boolean;
  open24Hours?: boolean;
  maxPrice?: number;
  sortBy?: 'distance' | 'freshness' | 'availability' | 'price';
}

export interface NearbyPharmacyResult {
  id: string;
  pharmacyId: string;
  pharmacyName: string;
  isVerified: boolean;
  address: string;
  phone?: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
  isOpen: boolean;
  is24Hours?: boolean;
  openingHoursText: string;
  stockStatus: StockStatus;
  status: StockStatus;
  quantity?: number;
  price?: number;
  notes?: string;
  updatedAt: string;
  isStale: boolean;
  freshness: 'fresh' | 'stale';
  medicineId: string;
  medicineName: string;
  genericName: string;
  strength: string;
  form: string;
  manufacturer?: string;
  prescriptionRequired?: boolean;
  isSynthetic?: boolean;
  isDemoData?: boolean;
  demoSeedBatchId?: string | null;
  seedVersion?: string | null;
  isLiveStock?: boolean;
  dataSource?: 'synthetic_demo' | 'verified_live';
  availabilityLabel?: string;
}

export interface AvailabilitySearchResponse {
  medicine: MedicineType | null;
  results: NearbyPharmacyResult[];
}

export async function searchNearbyAvailability(
  params: CustomerAvailabilitySearchParams
): Promise<AvailabilitySearchResponse> {
  assertDatabaseAvailable();
  const queryTrimmed = (params.query || '').trim();
  const medicineIdParam = (params.medicineId || '').trim();

  // 1. Resolve medicine(s) from catalogue
  let medicine: MedicineType | null = null;
  let candidateMedicines: MedicineType[] = [];
  if (medicineIdParam) {
    medicine = await findMedicineById(medicineIdParam);
    if (medicine) candidateMedicines = [medicine];
  }
  if (!medicine && queryTrimmed) {
    candidateMedicines = await searchCatalogue(queryTrimmed, undefined, 20);
    if (candidateMedicines.length > 0) {
      medicine = candidateMedicines[0];
    }
  }

  if (!medicine && medicineIdParam) {
    return { medicine: null, results: [] };
  }

  const customerLat = typeof params.lat === 'number' && Number.isFinite(params.lat) ? params.lat : undefined;
  const customerLng = typeof params.lng === 'number' && Number.isFinite(params.lng) ? params.lng : undefined;
  const radiusKm = typeof params.radiusKm === 'number' && params.radiusKm > 0 ? params.radiusKm : 15;

  let allPharmacies: any[] = [];
  if (isConnected()) {
    const pharmacyFilter: Record<string, unknown> = {
      status: { $nin: ['suspended', 'rejected', 'pending'] },
      verificationStatus: { $ne: 'Suspended' },
      $or: [{ status: 'verified' }, { verificationStatus: 'Verified' }],
    };
    if (customerLat !== undefined && customerLng !== undefined) {
      pharmacyFilter.location = {
        $geoWithin: {
          $centerSphere: [[customerLng, customerLat], radiusKm / 6371],
        },
      };
    }
    allPharmacies = await execQuery<any[]>(
      Pharmacy.find(pharmacyFilter),
      {
        select:
          'name address formattedAddress area phone location latitude longitude openingHours structuredHours status verificationStatus updatedAt isSynthetic isDemoData demoSeedBatchId seedVersion',
        lean: true,
      }
    );
  } else {
    allPharmacies = getAllInMemoryPharmacies().filter(
      (p: any) =>
        (p.status === 'verified' || p.verificationStatus === 'Verified') &&
        p.status !== 'suspended' &&
        p.verificationStatus !== 'Suspended'
    );
  }

  const pharmacyMap = new Map<string, any>();
  const pharmacyIdCandidates: Array<string | Types.ObjectId> = [];
  for (const p of allPharmacies as any[]) {
    const idStr = String(p._id || p.id);
    pharmacyMap.set(idStr, p);
    pharmacyIdCandidates.push(idStr);
    if (Types.ObjectId.isValid(idStr)) {
      pharmacyIdCandidates.push(new Types.ObjectId(idStr));
    }
  }

  const matchedMedIdSet = new Set<string>();
  for (const cand of candidateMedicines) {
    const candId = String(cand.id || (cand as any)._id || '');
    if (candId) matchedMedIdSet.add(candId);
  }
  const matchedMedIdStrings = Array.from(matchedMedIdSet);
  const matchedMedObjectIds = matchedMedIdStrings
    .filter((id) => Types.ObjectId.isValid(id))
    .map((id) => new Types.ObjectId(id));

  let allStocks: any[] = [];
  if (isConnected()) {
    if (pharmacyIdCandidates.length === 0) {
      allStocks = [];
    } else {
      const stockQuery: Record<string, unknown> = {
        pharmacyId: { $in: pharmacyIdCandidates },
      };
      if (matchedMedIdStrings.length > 0) {
        stockQuery.$or = [
          { medicineId: { $in: matchedMedIdStrings } },
          ...(matchedMedObjectIds.length > 0 ? [{ medicineId: { $in: matchedMedObjectIds } }] : []),
        ];
      }
      if (params.availability && params.availability !== 'all') {
        stockQuery.$and = [
          ...(Array.isArray(stockQuery.$and) ? (stockQuery.$and as any[]) : []),
          {
            $or: [{ status: params.availability }, { stockStatus: params.availability }],
          },
        ];
      }
      allStocks = await execQuery<any[]>(
        Stock.find(stockQuery),
        {
          select:
            'stockId pharmacyId medicineId status stockStatus quantity price notes updatedAt medicineName genericName strength form manufacturer prescriptionRequired isSynthetic isDemoData demoSeedBatchId seedVersion',
          lean: true,
        }
      );
    }
  } else {
    allStocks = getAllInMemoryStocks();
    if (matchedMedIdStrings.length > 0) {
      allStocks = allStocks.filter((s: any) => matchedMedIdSet.has(String(s.medicineId)));
    } else if (queryTrimmed) {
      const qTokens = queryTrimmed.toLowerCase().split(/\s+/).filter(Boolean);
      allStocks = allStocks.filter((s: any) => {
        const text = `${s.medicineName || ''} ${s.genericName || ''} ${s.strength || ''}`.toLowerCase();
        return qTokens.every((tok) => text.includes(tok));
      });
    }
  }

  // Batch-load referenced medicines when not already resolved
  const medicineCache = new Map<string, MedicineType>();
  for (const cand of candidateMedicines) {
    const candKey = String(cand.id || (cand as any)._id || '');
    if (candKey) medicineCache.set(candKey, cand);
  }
  if (isConnected() && allStocks.length > 0) {
    const missingMedIds = Array.from(
      new Set(allStocks.map((s) => String(s.medicineId)).filter((id) => id && !medicineCache.has(id)))
    );
    if (missingMedIds.length > 0) {
      const objectIds = missingMedIds
        .filter((id) => Types.ObjectId.isValid(id))
        .map((id) => new Types.ObjectId(id));
      const foundMeds = await execQuery<any[]>(
        Medicine.find({
          $or: [
            { id: { $in: missingMedIds } },
            ...(objectIds.length > 0 ? [{ _id: { $in: objectIds } }] : []),
          ],
        }),
        {
          select: 'id name brandName genericName strength form dosageForm manufacturer prescriptionRequired active',
          lean: true,
        }
      );
      for (const m of foundMeds) {
        const key = String(m.id || m._id);
        const mapped: MedicineType = {
          id: key,
          name: m.name || m.brandName,
          genericName: m.genericName,
          form: m.form || m.dosageForm || '',
          strength: m.strength,
          manufacturer: m.manufacturer,
          prescriptionRequired: Boolean(m.prescriptionRequired),
          active: m.active !== false,
        };
        medicineCache.set(key, mapped);
        if (m._id) medicineCache.set(String(m._id), mapped);
      }
    }
  }

  const now = new Date();
  const staleThresholdHours = await resolveStaleThresholdHours();

  const results: NearbyPharmacyResult[] = [];

  for (const stock of allStocks) {
    const pharmaId = String(stock.pharmacyId);
    const pharmacy = pharmacyMap.get(pharmaId);
    if (!pharmacy) continue;

    const stockStatus: StockStatus = stock.status || stock.stockStatus || 'out';
    if (params.availability && params.availability !== 'all' && stockStatus !== params.availability) continue;

    const coords = pharmacy.location?.coordinates;
    const pharmLng = coords?.[0] ?? pharmacy.longitude ?? 0;
    const pharmLat = coords?.[1] ?? pharmacy.latitude ?? 0;

    let distance = 0;
    if (customerLat !== undefined && customerLng !== undefined) {
      distance = calculateDistanceKm(customerLat, customerLng, pharmLat, pharmLng);
      if (distance > radiusKm) continue;
    }

    const hoursInput = getEffectiveHoursInput(pharmacy);
    const { isOpen, hoursText } = getPharmacyOpenState(hoursInput.schedule, now, hoursInput.fallbackText);
    const is24Hours = isPharmacy24Hours(pharmacy);
    if (params.openNow && !isOpen) continue;
    if (params.open24Hours && !is24Hours) continue;

    const itemPrice = typeof stock.price === 'number' ? stock.price : undefined;
    if (
      typeof params.maxPrice === 'number' &&
      Number.isFinite(params.maxPrice) &&
      itemPrice !== undefined &&
      itemPrice > params.maxPrice
    ) {
      continue;
    }

    const stockMedKey = String(stock.medicineId);
    let med: MedicineType | null = medicineCache.get(stockMedKey) ?? null;
    if (!med && !isConnected()) {
      med = await findMedicineById(stockMedKey);
      if (med) medicineCache.set(stockMedKey, med);
    }
    // Exclude stock for deactivated medicines from public customer discovery
    if (med && med.active === false) {
      continue;
    }

    const updatedAtIso =
      stock.updatedAt instanceof Date
        ? stock.updatedAt.toISOString()
        : String(stock.updatedAt || now.toISOString());
    const freshResult = calculateFreshness(updatedAtIso, staleThresholdHours, now);
    const isSyntheticRecord = Boolean(
      (stock as any).isSynthetic ||
        (stock as any).isDemoData ||
        (pharmacy as any).isSynthetic ||
        (pharmacy as any).isDemoData ||
        (!isFailClosedEnvironment() && !isConnected())
    );
    const syntheticMeta = buildSyntheticDisplayMetadata({
      isSynthetic: isSyntheticRecord,
      isDemoData: isSyntheticRecord,
      demoSeedBatchId: (stock as any).demoSeedBatchId ?? (pharmacy as any).demoSeedBatchId ?? null,
      seedVersion: (stock as any).seedVersion ?? (pharmacy as any).seedVersion ?? null,
    });

    results.push({
      id: String(stock._id || stock.stockId || stock.id),
      pharmacyId: pharmaId,
      pharmacyName: pharmacy.name,
      isVerified: true,
      address: pharmacy.formattedAddress || pharmacy.address || '',
      phone: pharmacy.phone,
      latitude: pharmLat,
      longitude: pharmLng,
      distanceKm: distance,
      isOpen,
      is24Hours,
      openingHoursText: hoursText || pharmacy.openingHours || 'Schedule on file',
      stockStatus,
      status: stockStatus,
      quantity: typeof stock.quantity === 'number' ? stock.quantity : undefined,
      price: itemPrice,
      notes: typeof stock.notes === 'string' && stock.notes.trim() ? stock.notes.trim() : undefined,
      updatedAt: updatedAtIso,
      isStale: freshResult.isStale,
      freshness: freshResult.freshness,
      medicineId: String(stock.medicineId),
      medicineName: med?.name || (med as any)?.brandName || stock.medicineName || 'Medicine',
      genericName: med?.genericName || stock.genericName || '',
      strength: med?.strength || stock.strength || '',
      form: med?.form || (med as any)?.dosageForm || stock.form || '',
      manufacturer: med?.manufacturer || stock.manufacturer,
      prescriptionRequired:
        typeof med?.prescriptionRequired === 'boolean'
          ? med.prescriptionRequired
          : stock.prescriptionRequired,
      ...syntheticMeta,
    });
  }

  if (params.sortBy === 'freshness') {
    results.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  } else if (params.sortBy === 'price') {
    results.sort((a, b) => (a.price ?? Number.POSITIVE_INFINITY) - (b.price ?? Number.POSITIVE_INFINITY));
  } else if (params.sortBy === 'availability') {
    const priority: Record<StockStatus, number> = {
      available: 0,
      low: 1,
      out: 2,
      unverified: 3,
    };
    results.sort((a, b) => (priority[a.stockStatus] ?? 9) - (priority[b.stockStatus] ?? 9));
  } else {
    results.sort((a, b) => a.distanceKm - b.distanceKm);
  }

  return { medicine: medicine as any, results };
}

export async function getPharmacyPublicAvailability(pharmacyId: string): Promise<any[]> {
  assertDatabaseAvailable();
  const stocks = isConnected()
    ? await execQuery<any[]>(
        Stock.find({ pharmacyId }),
        {
          select: 'medicineId status stockStatus quantity updatedAt isSynthetic isDemoData demoSeedBatchId seedVersion',
          lean: true,
        }
      )
    : getAllInMemoryStocks().filter((s: any) => String(s.pharmacyId) === pharmacyId);

  return stocks.map((s: any) => ({
    medicineId: String(s.medicineId),
    status: s.status || s.stockStatus || 'out',
    quantity: s.quantity,
    updatedAt: s.updatedAt,
    ...buildSyntheticDisplayMetadata(s),
  }));
}

export interface PublicPharmacyProfile {
  id: string;
  name: string;
  phone?: string;
  address: string;
  formattedAddress: string;
  area?: string;
  city?: string;
  latitude: number;
  longitude: number;
  openingHours: string;
  structuredHours?: Record<string, unknown>;
  isOpen: boolean;
  openingHoursText: string;
  status: 'verified' | 'pending';
  isVerified: boolean;
  licenseNo?: string;
  issuingAuthority?: string;
  licenseType?: string;
  isSynthetic?: boolean;
  isDemoData?: boolean;
}

function toPublicPharmacyProfile(pharmacy: any, now: Date): PublicPharmacyProfile {
  const isVerified =
    (pharmacy.status === 'verified' || pharmacy.verificationStatus === 'Verified') &&
    pharmacy.status !== 'suspended' &&
    pharmacy.verificationStatus !== 'Suspended';
  const coords = pharmacy.location?.coordinates;
  const lng = coords?.[0] ?? pharmacy.longitude ?? 90.3742;
  const lat = coords?.[1] ?? pharmacy.latitude ?? 23.7461;
  const hoursInput = getEffectiveHoursInput(pharmacy);
  const { isOpen, hoursText } = getPharmacyOpenState(hoursInput.schedule, now, hoursInput.fallbackText);
  const syntheticMeta = buildSyntheticDisplayMetadata(pharmacy);

  return {
    id: String(pharmacy._id || pharmacy.id),
    name: pharmacy.name,
    phone: pharmacy.phone,
    address: pharmacy.address || pharmacy.formattedAddress || '',
    formattedAddress: pharmacy.formattedAddress || pharmacy.address || '',
    area: pharmacy.area || undefined,
    city: pharmacy.city || undefined,
    latitude: lat,
    longitude: lng,
    openingHours: pharmacy.openingHours || '',
    structuredHours: pharmacy.structuredHours,
    isOpen,
    openingHoursText: hoursText || pharmacy.openingHours || 'Schedule on file',
    status: isVerified ? 'verified' : 'pending',
    isVerified,
    // Only expose regulatory license fields for verified pharmacies
    licenseNo: isVerified ? pharmacy.licenseNo : undefined,
    issuingAuthority: isVerified ? pharmacy.issuingAuthority : undefined,
    licenseType: isVerified ? pharmacy.licenseType : undefined,
    isSynthetic: syntheticMeta.isSynthetic,
    isDemoData: syntheticMeta.isDemoData,
  };
}

export async function listRegisteredPharmacies(query?: string): Promise<PublicPharmacyProfile[]> {
  assertDatabaseAvailable();
  const now = new Date();
  let rawList: any[] = [];

  if (isConnected()) {
    rawList = await execQuery<any[]>(
      Pharmacy.find({
        status: { $nin: ['suspended', 'rejected'] },
        verificationStatus: { $ne: 'Suspended' },
        $or: [
          { status: { $in: ['verified', 'pending'] } },
          { verificationStatus: 'Verified' },
        ],
      }),
      {
        select:
          'name phone address formattedAddress area city location latitude longitude openingHours structuredHours status verificationStatus licenseNo issuingAuthority licenseType isSynthetic isDemoData demoSeedBatchId seedVersion',
        lean: true,
      }
    );
  } else {
    rawList = getAllInMemoryPharmacies().filter(
      (p: any) =>
        (p.status === 'verified' ||
          p.status === 'pending' ||
          p.verificationStatus === 'Verified') &&
        p.status !== 'suspended' &&
        p.verificationStatus !== 'Suspended'
    );
  }

  let profiles = rawList.map((p) => toPublicPharmacyProfile(p, now));

  const trimmed = (query || '').trim().toLowerCase();
  if (trimmed) {
    profiles = profiles.filter((p) =>
      `${p.name} ${p.address} ${p.formattedAddress} ${p.area || ''} ${p.city || ''}`
        .toLowerCase()
        .includes(trimmed)
    );
  }

  profiles.sort((a, b) => {
    if (a.isVerified !== b.isVerified) return a.isVerified ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return profiles;
}

export async function getPublicPharmacyProfile(pharmacyId: string): Promise<{
  pharmacy: PublicPharmacyProfile;
  inventory: Array<{
    medicineId: string;
    medicineName: string;
    genericName: string;
    strength: string;
    form: string;
    stockStatus: StockStatus;
    quantity?: number;
    price?: number;
    notes?: string;
    updatedAt: string;
    isStale: boolean;
  }>;
} | null> {
  assertDatabaseAvailable();
  const id = String(pharmacyId || '').trim();
  if (!id) return null;

  let rawPharmacy: any = null;
  if (isConnected()) {
    const queryFilter: Record<string, unknown> = Types.ObjectId.isValid(id)
      ? { _id: new Types.ObjectId(id) }
      : { id };
    rawPharmacy = await execQuery<any>(
      Pharmacy.findOne({
        ...queryFilter,
        status: { $nin: ['suspended', 'rejected'] },
        verificationStatus: { $ne: 'Suspended' },
        $or: [
          { status: { $in: ['verified', 'pending'] } },
          { verificationStatus: 'Verified' },
        ],
      }),
      {
        select:
          'name phone address formattedAddress area city location latitude longitude openingHours structuredHours status verificationStatus licenseNo issuingAuthority licenseType isSynthetic isDemoData demoSeedBatchId seedVersion',
        lean: true,
      }
    );
  } else {
    rawPharmacy =
      getAllInMemoryPharmacies().find(
        (p: any) =>
          (String(p._id || p.id) === id) &&
          (p.status === 'verified' || p.status === 'pending' || p.verificationStatus === 'Verified') &&
          p.status !== 'suspended' &&
          p.verificationStatus !== 'Suspended'
      ) || null;
  }

  if (!rawPharmacy) return null;

  const now = new Date();
  const pharmacy = toPublicPharmacyProfile(rawPharmacy, now);
  const pharmaIdCandidates: Array<string | Types.ObjectId> = [pharmacy.id];
  if (Types.ObjectId.isValid(pharmacy.id)) {
    pharmaIdCandidates.push(new Types.ObjectId(pharmacy.id));
  }

  const staleThresholdHours = await resolveStaleThresholdHours();
  const rawStocks = isConnected()
    ? await execQuery<any[]>(
        Stock.find({ pharmacyId: { $in: pharmaIdCandidates } }),
        {
          select: 'medicineId status stockStatus quantity price notes updatedAt medicineName genericName strength form',
          lean: true,
        }
      )
    : getAllInMemoryStocks().filter((s: any) => String(s.pharmacyId) === pharmacy.id);

  const inventory: Array<{
    medicineId: string;
    medicineName: string;
    genericName: string;
    strength: string;
    form: string;
    stockStatus: StockStatus;
    quantity?: number;
    price?: number;
    notes?: string;
    updatedAt: string;
    isStale: boolean;
  }> = [];

  const activeMedIds = new Set<string>();
  if (isConnected() && rawStocks.length > 0) {
    const medIds = Array.from(new Set(rawStocks.map((s) => String(s.medicineId))));
    const medObjectIds = medIds.filter((m) => Types.ObjectId.isValid(m)).map((m) => new Types.ObjectId(m));
    const activeMeds = await execQuery<any[]>(
      Medicine.find({
        active: { $ne: false },
        $or: [{ id: { $in: medIds } }, ...(medObjectIds.length > 0 ? [{ _id: { $in: medObjectIds } }] : [])],
      }),
      { select: '_id id', lean: true }
    );
    for (const m of activeMeds) {
      if (m._id) activeMedIds.add(String(m._id));
      if (m.id) activeMedIds.add(String(m.id));
    }
  }

  for (const s of rawStocks) {
    const medId = String(s.medicineId);
    if (isConnected() && activeMedIds.size > 0 && !activeMedIds.has(medId)) continue;
    const med = !isConnected() ? await findMedicineById(medId) : null;
    if (med && med.active === false) continue;
    const updatedAtIso =
      s.updatedAt instanceof Date
        ? s.updatedAt.toISOString()
        : String(s.updatedAt || now.toISOString());
    const fresh = calculateFreshness(updatedAtIso, staleThresholdHours, now);
    const stockStatus: StockStatus = s.status || s.stockStatus || 'out';

    inventory.push({
      medicineId: medId,
      medicineName: s.medicineName || med?.name || (med as any)?.brandName || 'Medicine',
      genericName: s.genericName || med?.genericName || '',
      strength: s.strength || med?.strength || '',
      form: s.form || med?.form || (med as any)?.dosageForm || '',
      stockStatus,
      quantity: typeof s.quantity === 'number' ? s.quantity : undefined,
      price: typeof s.price === 'number' ? s.price : undefined,
      notes: typeof s.notes === 'string' && s.notes.trim() ? s.notes.trim() : undefined,
      updatedAt: updatedAtIso,
      isStale: fresh.isStale,
    });
  }

  return { pharmacy, inventory };
}
