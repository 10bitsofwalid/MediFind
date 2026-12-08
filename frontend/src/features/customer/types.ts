// frontend/src/features/customer/types.ts
import type { StockStatus } from '../../types/pharmacy';

export type AvailabilityFilter = 'all' | 'available' | 'low' | 'out' | 'unverified';
export type SortOption = 'distance' | 'freshness' | 'availability' | 'price';

export interface CustomerSearchParams {
  query: string; // Brand, generic name, or strength
  area?: string; // Manual area string fallback, e.g. "Dhanmondi, Dhaka"
  latitude?: number;
  longitude?: number;
  distanceKm?: number; // e.g. 5, 10, 25
  availability?: AvailabilityFilter;
  openNow?: boolean;
  open24Hours?: boolean;
  maxPrice?: number | null;
  sortBy?: SortOption;
}

export interface NearbyPharmacyResult {
  id: string;
  pharmacyId: string;
  pharmacyName: string;
  isVerified: boolean; // Must NEVER present unverified pharmacy as verified
  address: string;
  phone?: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
  isOpen: boolean;
  is24Hours?: boolean;
  openingHoursText: string;
  stockStatus: StockStatus;
  quantity?: number;
  price?: number;
  notes?: string;
  updatedAt: string; // ISO 8601 timestamp
  isStale: boolean;
  medicineId: string;
  medicineName: string;
  genericName: string;
  strength: string;
  form: string;
  isDemoData?: boolean; // Flag to label seeded/demo data honestly
}

export interface MedicineSuggestion {
  id: string;
  name: string;
  genericName: string;
  strength: string;
  form: string;
  prescriptionRequired?: boolean;
}

