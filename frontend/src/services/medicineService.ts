// frontend/src/services/medicineService.ts
import axios from 'axios';
import { api } from './api';
import type { NearbyPharmacyResult, MedicineSuggestion } from '../features/customer/types';
import type { StockStatus, Pharmacy, WeeklyHours } from '../types/pharmacy';
import type { StockInventoryRecord } from '../types/medicine';
import { calculateDistanceKm, resolveAreaCoordinates } from '../features/customer/utils/geoUtils';
import { isMockApiEnabled } from './pharmacyService';
import { ensureMockDataSeeded } from './mockSeedData';
import { getStoredCatalogue } from './adminService';

export interface MedicineCatalogueDetails extends MedicineSuggestion {
  manufacturer?: string;
  category?: string;
  isCatalogueVerified: boolean;
  sameGenericAlternatives?: string[];
  description?: string;
  usageInfo?: string;
  storageInfo?: string;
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
  structuredHours?: Record<
    string,
    {
      open?: string;
      close?: string;
      closed?: boolean;
      isOpen?: boolean;
      openTime?: string;
      closeTime?: string;
      is24Hours?: boolean;
    }
  >;
  isOpen: boolean;
  openingHoursText: string;
  status: 'verified' | 'pending';
  isVerified: boolean;
  licenseNo?: string;
  issuingAuthority?: string;
  licenseType?: string;
  isDemoData?: boolean;
}

export interface PublicPharmacyInventoryItem {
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
}

export interface PublicPharmacyProfileDetail {
  pharmacy: PublicPharmacyProfile;
  inventory: PublicPharmacyInventoryItem[];
}

// Core medicine catalogue
const MASTER_MEDICINE_CATALOGUE: MedicineCatalogueDetails[] = [
  {
    id: 'med_001',
    name: 'Napa Extra 500 mg tablet',
    genericName: 'Paracetamol + Caffeine',
    form: 'Tablet',
    strength: '500 mg + 65 mg',
    manufacturer: 'Beximco Pharmaceuticals Ltd.',
    category: 'Analgesic & Antipyretic',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Ace Plus 500 mg', 'Fast Plus', 'Ge-Napa Extra'],
    description: 'Fast-acting analgesic and antipyretic for fever, headache, and body aches.',
    usageInfo:
      'Combines paracetamol with caffeine as an analgesic-antipyretic formulation commonly referenced for fever, tension headaches, and mild-to-moderate aches.',
    storageInfo: 'Store in a cool, dry place below 25°C away from direct moisture.',
  },
  {
    id: 'med-paracetamol-500',
    name: 'Paracetamol 500 mg tablet',
    genericName: 'Paracetamol',
    form: 'Tablet',
    strength: '500 mg',
    manufacturer: 'Square Pharmaceuticals Ltd.',
    category: 'Analgesic & Antipyretic',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Napa 500 mg', 'Ace 500 mg', 'Panadol 500 mg', 'Fast 500 mg'],
    description: 'Standard oral pain reliever and fever reducer.',
    usageInfo:
      'Non-opioid analgesic and antipyretic widely listed for temporary relief of fever, headaches, muscle aches, and mild joint discomfort.',
    storageInfo: 'Store at room temperature below 30°C in original blister packaging.',
  },
  {
    id: 'med-panadol-500',
    name: 'Panadol 500 mg tablet',
    genericName: 'Paracetamol',
    form: 'Tablet',
    strength: '500 mg',
    manufacturer: 'GSK Consumer Healthcare',
    category: 'Analgesic & Antipyretic',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Paracetamol 500 mg', 'Napa 500 mg', 'Ace 500 mg'],
    description: 'Microencapsulated paracetamol tablet formulation.',
    usageInfo:
      'Paracetamol-based analgesic and fever-reducing tablet formulated for rapid disintegration.',
    storageInfo: 'Keep dry below 25°C and out of reach of children.',
  },
  {
    id: 'med-amoxicillin-500',
    name: 'Amoxicillin 500 mg capsule',
    genericName: 'Amoxicillin',
    form: 'Capsule',
    strength: '500 mg',
    manufacturer: 'Beximco Pharma',
    category: 'Penicillin Antibiotic (Rx)',
    isCatalogueVerified: true,
    prescriptionRequired: true,
    sameGenericAlternatives: ['Moxacil 500 mg', 'Tyclav 500 mg', 'Fimoxyl 500 mg'],
    description: 'Moderate-spectrum bactericidal penicillin class antibiotic.',
    usageInfo:
      'Beta-lactam antibacterial agent used strictly under a licensed physician’s prescription for susceptible bacterial infections.',
    storageInfo: 'Store tightly closed in a dry place below 25°C.',
  },
  {
    id: 'med-cetirizine-10',
    name: 'Cetirizine 10 mg tablet',
    genericName: 'Cetirizine Hydrochloride',
    form: 'Tablet',
    strength: '10 mg',
    manufacturer: 'Incepta Pharmaceuticals Ltd.',
    category: 'Antihistamine',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Alatrol 10 mg', 'Cetriz 10 mg', 'Atrizin 10 mg'],
    description: 'Non-sedating selective H1 receptor antihistamine for allergies.',
    usageInfo:
      'Second-generation oral antihistamine referenced for seasonal allergic rhinitis, sneezing, watery eyes, and itching.',
    storageInfo: 'Keep in a cool, dry place protected from light.',
  },
  {
    id: 'med-seclo-20',
    name: 'Seclo 20 mg capsule',
    genericName: 'Omeprazole',
    form: 'Capsule',
    strength: '20 mg',
    manufacturer: 'Square Pharmaceuticals Ltd.',
    category: 'Proton Pump Inhibitor (PPI)',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Losectil 20 mg', 'Proceptin 20 mg', 'Omez 20 mg'],
    description: 'Proton pump inhibitor (PPI) reducing stomach acid production.',
    usageInfo:
      'Gastric acid secretion inhibitor commonly referenced for acid reflux, heartburn, and peptic ulcer management.',
    storageInfo: 'Store below 25°C in a moisture-free container.',
  },
  {
    id: 'med-azithrocin-500',
    name: 'Azithrocin 500 mg tablet',
    genericName: 'Azithromycin',
    form: 'Tablet',
    strength: '500 mg',
    manufacturer: 'Aristopharma Ltd.',
    category: 'Macrolide Antibiotic (Rx)',
    isCatalogueVerified: true,
    prescriptionRequired: true,
    sameGenericAlternatives: ['Zimax 500 mg', 'Tridosil 500 mg'],
    description: 'Macrolide antibacterial agent.',
    usageInfo:
      'Prescription macrolide antibacterial listed for clinician-directed treatment of respiratory and soft-tissue infections.',
    storageInfo: 'Store at controlled room temperature between 15°C and 30°C.',
  },
  {
    id: 'med-ibuprofen-200',
    name: 'Ibuprofen 200 mg tablet',
    genericName: 'Ibuprofen',
    form: 'Tablet',
    strength: '200 mg',
    manufacturer: 'Renata Limited',
    category: 'NSAID Anti-inflammatory',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Flamyd 200 mg', 'Profen 200 mg'],
    description: 'NSAID for pain, inflammation, and stiffness relief.',
    usageInfo:
      'Nonsteroidal anti-inflammatory drug (NSAID) referenced for temporary relief of inflammation, mild musculoskeletal pain, and fever.',
    storageInfo: 'Store at room temperature away from heat and humidity.',
  },
  {
    id: 'med-vitamin-d-1000',
    name: 'Vitamin D3 1000 IU capsule',
    genericName: 'Cholecalciferol',
    form: 'Capsule',
    strength: '1000 IU',
    manufacturer: 'Healthcare Pharmaceuticals Ltd.',
    category: 'Vitamin & Supplement',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['D-Rise 1000 IU', 'Ostocal D'],
    description: 'Fat-soluble vitamin D3 supplement.',
    usageInfo:
      'Dietary cholecalciferol supplement supporting calcium absorption and general bone health.',
    storageInfo: 'Store in a cool, dry place away from direct sunlight.',
  },
  {
    id: 'med_napa_500',
    name: 'Napa 500 mg tablet',
    genericName: 'Paracetamol',
    form: 'Tablet',
    strength: '500 mg',
    manufacturer: 'Beximco Pharmaceuticals Ltd.',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Ace 500 mg', 'Panadol 500 mg', 'Napa Extra'],
    description: 'Analgesic and antipyretic for fever and mild-to-moderate pain.',
  },
  {
    id: 'med_ace_500',
    name: 'Ace 500 mg tablet',
    genericName: 'Paracetamol',
    form: 'Tablet',
    strength: '500 mg',
    manufacturer: 'Square Pharmaceuticals PLC',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Napa 500 mg', 'Panadol 500 mg'],
    description: 'Oral fever reducer and pain reliever.',
  },
  {
    id: 'med_fexo_120',
    name: 'Fexo 120 mg tablet',
    genericName: 'Fexofenadine Hydrochloride',
    form: 'Tablet',
    strength: '120 mg',
    manufacturer: 'Square Pharmaceuticals PLC',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Fexofast 120 mg', 'Telfast 120 mg'],
    description: 'Non-drowsy antihistamine for seasonal allergies.',
  },
  {
    id: 'med_monas_10',
    name: 'Monas 10 mg tablet',
    genericName: 'Montelukast',
    form: 'Tablet',
    strength: '10 mg',
    manufacturer: 'ACME Laboratories Ltd.',
    isCatalogueVerified: true,
    prescriptionRequired: true,
    sameGenericAlternatives: ['Montair 10 mg', 'M-Kast 10 mg'],
    description: 'Leukotriene receptor antagonist for asthma and allergic rhinitis.',
  },
  {
    id: 'med_sergel_20',
    name: 'Sergel 20 mg capsule',
    genericName: 'Esomeprazole',
    form: 'Capsule',
    strength: '20 mg',
    manufacturer: 'Healthcare Pharmaceuticals Ltd.',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Maxpro 20 mg', 'Nexum 20 mg'],
    description: 'Proton pump inhibitor for acid reflux and gastritis.',
  },
  {
    id: 'med_losectil_20',
    name: 'Losectil 20 mg capsule',
    genericName: 'Omeprazole',
    form: 'Capsule',
    strength: '20 mg',
    manufacturer: 'Eskayef Pharmaceuticals Ltd.',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Seclo 20 mg', 'Omez 20 mg'],
    description: 'Proton pump inhibitor for gastric acid suppression.',
  },
  {
    id: 'med_ceevit_250',
    name: 'Ceevit 250 mg chewable tablet',
    genericName: 'Ascorbic Acid (Vitamin C)',
    form: 'Chewable Tablet',
    strength: '250 mg',
    manufacturer: 'Square Pharmaceuticals PLC',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Cevit 250 mg', 'Vasco-C 250 mg'],
    description: 'Vitamin C chewable supplement for immune support.',
  },
  {
    id: 'med_ors_saline',
    name: 'ORSaline-N 10.25 g sachet',
    genericName: 'Oral Rehydration Salts',
    form: 'Sachet',
    strength: '10.25 g',
    manufacturer: 'SMC Enterprise Ltd.',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Tasty Saline', 'ORS Plus'],
    description: 'WHO-formulated oral rehydration salts for dehydration.',
  },
  {
    id: 'med_antacid_plus',
    name: 'Entacyd Plus chewable tablet',
    genericName: 'Aluminium Hydroxide + Magnesium Hydroxide + Simethicone',
    form: 'Chewable Tablet',
    strength: '400 mg + 400 mg + 30 mg',
    manufacturer: 'Square Pharmaceuticals PLC',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Gavisol', 'Antacid Max'],
    description: 'Antacid and anti-flatulent for heartburn and acidity.',
  },
  {
    id: 'med_ciprocin_500',
    name: 'Ciprocin 500 mg tablet',
    genericName: 'Ciprofloxacin',
    form: 'Tablet',
    strength: '500 mg',
    manufacturer: 'Square Pharmaceuticals PLC',
    isCatalogueVerified: true,
    prescriptionRequired: true,
    sameGenericAlternatives: ['Ciprox 500 mg', 'Flontin 500 mg'],
    description: 'Fluoroquinolone antibacterial agent.',
  },
  {
    id: 'med_amlodipine_5',
    name: 'Amdocal 5 mg tablet',
    genericName: 'Amlodipine',
    form: 'Tablet',
    strength: '5 mg',
    manufacturer: 'Beximco Pharmaceuticals Ltd.',
    isCatalogueVerified: true,
    prescriptionRequired: true,
    sameGenericAlternatives: ['Camlodin 5 mg', 'Norvasc 5 mg'],
    description: 'Calcium channel blocker for hypertension management.',
  },
  {
    id: 'med_atorvastatin_10',
    name: 'Atova 10 mg tablet',
    genericName: 'Atorvastatin',
    form: 'Tablet',
    strength: '10 mg',
    manufacturer: 'Incepta Pharmaceuticals Ltd.',
    isCatalogueVerified: true,
    prescriptionRequired: true,
    sameGenericAlternatives: ['Lipitor 10 mg', 'Tavas 10 mg'],
    description: 'Statin medication for cholesterol and lipid control.',
  },
  {
    id: 'med_metformin_500',
    name: 'Comet 500 mg tablet',
    genericName: 'Metformin Hydrochloride',
    form: 'Tablet',
    strength: '500 mg',
    manufacturer: 'Square Pharmaceuticals PLC',
    isCatalogueVerified: true,
    prescriptionRequired: true,
    sameGenericAlternatives: ['Glucophage 500 mg', 'Informet 500 mg'],
    description: 'Antidiabetic agent for type 2 diabetes glycemic control.',
  },
];

// Baseline verified pharmacies in Dhaka
const BASELINE_PHARMACIES: Pharmacy[] = [
  {
    _id: 'pharma-1',
    id: 'pharma-1',
    name: 'Green Cross Pharmacy',
    phone: '+8801711000001',
    address: '14 Lake Road, Dhanmondi, Dhaka',
    formattedAddress: '14 Lake Road, Dhanmondi, Dhaka',
    latitude: 23.7461,
    longitude: 90.3742,
    location: { type: 'Point', coordinates: [90.3742, 23.7461] },
    openingHours: 'Mon-Sun: 08:00 - 22:00',
    status: 'verified',
    licenseNo: 'DGDA-DH-48912',
  },
  {
    _id: 'pharma-2',
    id: 'pharma-2',
    name: 'CarePoint Pharmacy',
    phone: '+8801711000002',
    address: '28 Road 7A, Dhanmondi, Dhaka',
    formattedAddress: '28 Road 7A, Dhanmondi, Dhaka',
    latitude: 23.7505,
    longitude: 90.3795,
    location: { type: 'Point', coordinates: [90.3795, 23.7505] },
    openingHours: 'Mon-Sun: 09:00 - 21:00',
    status: 'verified',
    licenseNo: 'DGDA-DH-51204',
  },
  {
    _id: 'pharma-3',
    id: 'pharma-3',
    name: 'CityWell Pharmacy',
    phone: '+8801711000003',
    address: 'Plot 12, Mirpur Road, Dhaka',
    formattedAddress: 'Plot 12, Mirpur Road, Dhaka',
    latitude: 23.7550,
    longitude: 90.3850,
    location: { type: 'Point', coordinates: [90.3850, 23.7550] },
    openingHours: 'Mon-Sun: 08:30 - 23:00',
    status: 'verified',
    licenseNo: 'DGDA-DH-39821',
  },
  {
    _id: 'pharma-unverified-4',
    id: 'pharma-unverified-4',
    name: 'Metro Care Chemists (Pending Verification)',
    phone: '+8801711999999',
    address: '32 Central Road, Dhanmondi, Dhaka',
    formattedAddress: '32 Central Road, Dhanmondi, Dhaka',
    latitude: 23.7410,
    longitude: 90.3800,
    location: { type: 'Point', coordinates: [90.3800, 23.7410] },
    openingHours: 'Mon-Sun: 10:00 - 20:00',
    status: 'pending', // Must NEVER show as verified!
    licenseNo: 'DGDA-PENDING-001',
  },
];

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

function normalizeBackendMedicine(raw: unknown): MedicineCatalogueDetails | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = String(obj.id || obj._id || '').trim();
  const name = String(obj.name || obj.brandName || '').trim();
  if (!id || !name) return null;
  const genericName = String(obj.genericName || '').trim();
  const strength = String(obj.strength || '').trim();
  const form = String(obj.form || obj.dosageForm || '').trim();
  const manufacturer = typeof obj.manufacturer === 'string' ? obj.manufacturer : undefined;
  const category = typeof obj.category === 'string' ? obj.category : undefined;
  const description = typeof obj.description === 'string' ? obj.description : undefined;
  const usageInfo = typeof obj.usageInfo === 'string' ? obj.usageInfo : description;
  const storageInfo = typeof obj.storageInfo === 'string' ? obj.storageInfo : undefined;
  const rawAlts = Array.isArray(obj.sameGenericAlternatives) ? obj.sameGenericAlternatives : [];
  const sameGenericAlternatives = rawAlts
    .map((alt) => {
      if (typeof alt === 'string') return alt;
      if (alt && typeof alt === 'object') {
        const a = alt as Record<string, unknown>;
        return String(a.brandName || a.name || '').trim();
      }
      return '';
    })
    .filter(Boolean);

  return {
    id,
    name,
    genericName,
    strength,
    form,
    manufacturer,
    category,
    isCatalogueVerified: obj.active !== false,
    prescriptionRequired: Boolean(obj.prescriptionRequired),
    sameGenericAlternatives: sameGenericAlternatives.length > 0 ? sameGenericAlternatives : undefined,
    description,
    usageInfo,
    storageInfo,
  };
}

const MOCK_APP_STORAGE_PREFIX = 'medifind_mock_pharmacy_application';
const BASELINE_PHARMACY_IDS = new Set([
  'pharma-1',
  'pharma-2',
  'pharma-3',
  'pharma-unverified-4',
]);

interface StoredMockAppData {
  name: string;
  phone?: string;
  formattedAddress?: string;
  streetAddress?: string;
  area?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  openingHours?: string;
  structuredHours?: WeeklyHours;
  licenseNo?: string;
  issuingAuthority?: string;
  licenseType?: string;
}

interface StoredMockApp {
  pharmacyId?: string;
  applicationId?: string;
  status?: 'pending' | 'verified' | 'rejected' | 'suspended';
  data?: StoredMockAppData;
}

function readAllMockPharmacyApplications(): Array<StoredMockApp & { data: StoredMockAppData }> {
  const results: Array<StoredMockApp & { data: StoredMockAppData }> = [];
  const seenIds = new Set<string>();
  if (typeof localStorage === 'undefined') return results;

  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith(MOCK_APP_STORAGE_PREFIX)) continue;
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as StoredMockApp;
      if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data.name !== 'string' || !parsed.data.name) {
        continue;
      }
      const dedupId = String(parsed.pharmacyId || parsed.applicationId || key);
      if (seenIds.has(dedupId)) continue;
      seenIds.add(dedupId);
      results.push({ ...parsed, data: parsed.data });
    } catch {
      // ignore malformed storage entries
    }
  }
  return results;
}

function computeMockOpenState(
  structuredHours?: Record<string, { isOpen?: boolean; openTime?: string; closeTime?: string; is24Hours?: boolean; open?: string; close?: string; closed?: boolean }>
): boolean {
  if (!structuredHours || typeof structuredHours !== 'object') return true;
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const now = new Date();
  const today = structuredHours[days[now.getDay()]];
  if (!today) return true;
  if (today.closed === true || today.isOpen === false) return false;
  if (today.is24Hours) return true;
  const openStr = today.openTime || today.open;
  const closeStr = today.closeTime || today.close;
  if (!openStr || !closeStr) return true;
  const [oh, om] = openStr.split(':').map(Number);
  const [ch, cm] = closeStr.split(':').map(Number);
  if (!Number.isFinite(oh) || !Number.isFinite(om) || !Number.isFinite(ch) || !Number.isFinite(cm)) {
    return true;
  }
  const curMin = now.getHours() * 60 + now.getMinutes();
  const openMin = oh * 60 + om;
  const closeMin = ch * 60 + cm;
  return closeMin >= openMin ? curMin >= openMin && curMin <= closeMin : curMin >= openMin || curMin <= closeMin;
}

function getMockCombinedCatalogue(): MedicineCatalogueDetails[] {
  const combined = [...MASTER_MEDICINE_CATALOGUE];
  const seen = new Set(combined.map((m) => m.id));
  try {
    const adminMeds = getStoredCatalogue();
    for (const m of adminMeds) {
      if (!m || m.active === false || seen.has(m.id)) continue;
      seen.add(m.id);
      combined.push({
        id: m.id,
        name: m.name,
        genericName: m.genericName,
        strength: m.strength,
        form: m.form,
        manufacturer: m.manufacturer,
        isCatalogueVerified: true,
        prescriptionRequired: Boolean(m.prescriptionRequired),
        description: m.description,
      });
    }
  } catch {
    // ignore storage errors
  }
  return combined;
}

function getMockAllPharmacies(): PublicPharmacyProfile[] {
  ensureMockDataSeeded();
  const list: PublicPharmacyProfile[] = [];
  const seenIds = new Set<string>();

  for (const parsedApp of readAllMockPharmacyApplications()) {
    const id = parsedApp.pharmacyId || parsedApp.applicationId || 'pharma-local-registered';
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const isVerified = parsedApp.status === 'verified';
    if (parsedApp.status !== 'verified' && parsedApp.status !== 'pending') continue;
    list.push({
      id,
      name: parsedApp.data.name,
      phone: parsedApp.data.phone || '+8801711000099',
      address: parsedApp.data.formattedAddress || parsedApp.data.streetAddress || 'Dhaka',
      formattedAddress:
        parsedApp.data.formattedAddress || parsedApp.data.streetAddress || 'Dhaka',
      area: parsedApp.data.area || undefined,
      city: parsedApp.data.city || 'Dhaka',
      latitude: parsedApp.data.latitude || 23.748,
      longitude: parsedApp.data.longitude || 90.376,
      openingHours: parsedApp.data.openingHours || 'Mon-Sun: 09:00 - 21:00',
      structuredHours: parsedApp.data.structuredHours as PublicPharmacyProfile['structuredHours'],
      isOpen: computeMockOpenState(parsedApp.data.structuredHours),
      openingHoursText: parsedApp.data.openingHours || 'Mon-Sun: 09:00 - 21:00',
      status: isVerified ? 'verified' : 'pending',
      isVerified,
      licenseNo: isVerified ? parsedApp.data.licenseNo : undefined,
      issuingAuthority: isVerified ? parsedApp.data.issuingAuthority || 'DGDA' : undefined,
      licenseType: isVerified ? parsedApp.data.licenseType : undefined,
      isDemoData: true,
    });
  }

  for (const p of BASELINE_PHARMACIES) {
    const id = p.id || p._id;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const isVerified = p.status === 'verified';
    list.push({
      id,
      name: p.name,
      phone: p.phone,
      address: p.address,
      formattedAddress: p.formattedAddress || p.address,
      area: p.area || 'Dhanmondi',
      city: p.city || 'Dhaka',
      latitude: p.latitude || p.location?.coordinates[1] || 23.7461,
      longitude: p.longitude || p.location?.coordinates[0] || 90.3742,
      openingHours: p.openingHours,
      isOpen: true,
      openingHoursText: p.openingHours || 'Open until 10:00 PM',
      status: isVerified ? 'verified' : 'pending',
      isVerified,
      licenseNo: isVerified ? p.licenseNo : undefined,
      issuingAuthority: isVerified ? 'DGDA (Directorate General of Drug Administration)' : undefined,
      licenseType: isVerified ? 'Retail Drug Licence' : undefined,
      isDemoData: true,
    });
  }

  return list;
}

export const medicineService = {
  /**
   * Get medicine specifications by ID or name
   */
  async getMedicineById(idOrName: string): Promise<MedicineCatalogueDetails | null> {
    const rawTarget = idOrName.trim();
    const target = rawTarget.toLowerCase();
    if (!target) return null;

    if (!isMockApiEnabled()) {
      try {
        if (OBJECT_ID_REGEX.test(rawTarget)) {
          const res = await api.get(`/v1/medicines/${encodeURIComponent(rawTarget)}`);
          const payload = res.data?.data ?? res.data;
          const med = payload?.medicine ?? payload;
          const normalized = normalizeBackendMedicine(med);
          if (normalized && Array.isArray(payload?.sameGenericAlternatives)) {
            const alts = payload.sameGenericAlternatives
              .map((a: Record<string, unknown>) => String(a.brandName || a.name || '').trim())
              .filter(Boolean);
            if (alts.length > 0) normalized.sameGenericAlternatives = alts;
          }
          return normalized;
        }

        const listRes = await api.get('/medicines', { params: { q: rawTarget, limit: 10 } });
        const listRaw = listRes.data?.data ?? listRes.data;
        if (Array.isArray(listRaw) && listRaw.length > 0) {
          const exact = listRaw.find(
            (m: Record<string, unknown>) =>
              String(m.id || m._id || '') === rawTarget ||
              String(m.name || m.brandName || '').toLowerCase() === target
          );
          return normalizeBackendMedicine(exact || listRaw[0]);
        }
        return null;
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response?.status === 404) {
          return null;
        }
        throw new Error('Could not reach the MediFind medicine catalogue service. Please try again.', { cause: err });
      }
    }

    const mockCatalogue = getMockCombinedCatalogue();
    const exactMatch = mockCatalogue.find(
      (m) => m.id === idOrName || m.name.toLowerCase() === target
    );
    if (exactMatch) return exactMatch;

    const partialMatch = mockCatalogue.find(
      (m) => m.name.toLowerCase().includes(target) || m.genericName.toLowerCase().includes(target)
    );
    return partialMatch || MASTER_MEDICINE_CATALOGUE[1]; // default Paracetamol 500mg
  },

  /**
   * Database-backed search for nearby pharmacies reporting stock for a medicine.
   */
  async searchNearbyPharmacies(params: {
    query: string;
    medicineId?: string;
    area?: string;
    latitude?: number;
    longitude?: number;
    radiusKm?: number;
  }): Promise<{ medicine: MedicineCatalogueDetails | null; results: NearbyPharmacyResult[] }> {
    const queryTrimmed = params.query.trim();
    if (!queryTrimmed) {
      return { medicine: null, results: [] };
    }

    // Resolve coordinates from exact GPS params or area fallback
    const hasExactCoords =
      typeof params.latitude === 'number' &&
      Number.isFinite(params.latitude) &&
      typeof params.longitude === 'number' &&
      Number.isFinite(params.longitude);
    const coords = hasExactCoords
      ? { lat: params.latitude as number, lng: params.longitude as number }
      : resolveAreaCoordinates(params.area);

    const radius = params.radiusKm || 15;

    // Live API path (production and when VITE_USE_MOCK_API=false): never fall back to fake pharmacies
    if (!isMockApiEnabled()) {
      const explicitMedId = params.medicineId?.trim() || undefined;
      try {
        const response = await api.get('/pharmacies/nearby', {
          params: {
            q: queryTrimmed,
            ...(explicitMedId ? { medicineId: explicitMedId } : {}),
            lat: coords.lat,
            lng: coords.lng,
            radiusKm: radius,
          },
        });
        const apiMedicine = normalizeBackendMedicine(response.data?.medicine) || (await this.getMedicineById(explicitMedId || queryTrimmed).catch(() => null));
        const rawResults = response.data?.results ?? response.data?.data?.results;
        return {
          medicine: apiMedicine,
          results: Array.isArray(rawResults) ? rawResults : [],
        };
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response?.data?.error?.message) {
          throw new Error(String(err.response.data.error.message), { cause: err });
        }
        throw new Error('Unable to retrieve nearby pharmacy stock data right now. Please try again.', { cause: err });
      }
    }

    // Development mock adapter path
    ensureMockDataSeeded();
    const medicine = await this.getMedicineById(queryTrimmed);
    const mockCatalogue = getMockCombinedCatalogue();

    // Retrieve registered pharmacies (seeded + user-scoped onboarding applications take precedence over baseline)
    const allPharmacies: Pharmacy[] = [];
    const seenPharmaIds = new Set<string>();

    for (const parsedApp of readAllMockPharmacyApplications()) {
      const id = parsedApp.pharmacyId || parsedApp.applicationId || 'pharma-local-registered';
      if (seenPharmaIds.has(id)) continue;
      seenPharmaIds.add(id);
      if (parsedApp.status === 'suspended' || parsedApp.status === 'rejected') continue;
      allPharmacies.push({
        _id: id,
        id,
        name: parsedApp.data.name,
        phone: parsedApp.data.phone || '+8801711000099',
        address: parsedApp.data.formattedAddress || parsedApp.data.streetAddress || 'Dhaka',
        formattedAddress: parsedApp.data.formattedAddress || parsedApp.data.streetAddress || 'Dhaka',
        latitude: parsedApp.data.latitude || 23.748,
        longitude: parsedApp.data.longitude || 90.376,
        location: {
          type: 'Point',
          coordinates: [parsedApp.data.longitude || 90.376, parsedApp.data.latitude || 23.748],
        },
        openingHours: parsedApp.data.openingHours || 'Mon-Sun: 09:00 - 21:00',
        structuredHours: parsedApp.data.structuredHours,
        status: parsedApp.status || 'pending',
        licenseNo: parsedApp.data.licenseNo || '',
      });
    }

    for (const basePharma of BASELINE_PHARMACIES) {
      const id = basePharma.id || basePharma._id;
      if (seenPharmaIds.has(id)) continue;
      seenPharmaIds.add(id);
      allPharmacies.push(basePharma);
    }

    const queryLower = queryTrimmed.toLowerCase();
    const isErrorTrigger = queryLower === 'error_trigger' || queryLower === 'network_failure';
    if (isErrorTrigger) {
      throw new Error('Network connection timeout: Unable to query nearby pharmacy inventory.');
    }

    const queryWords = queryLower.split(/\s+/).filter(Boolean);
    const isKnownInCatalogue = mockCatalogue.some((m) => {
      const targetString = `${m.name} ${m.genericName} ${m.strength}`.toLowerCase();
      return queryWords.every((word) => targetString.includes(word));
    });

    const results: NearbyPharmacyResult[] = [];

    for (const pharmacy of allPharmacies) {
      const pharmaLat = pharmacy.latitude || pharmacy.location?.coordinates[1] || 23.7461;
      const pharmaLng = pharmacy.longitude || pharmacy.location?.coordinates[0] || 90.3742;

      const distance = calculateDistanceKm(coords.lat, coords.lng, pharmaLat, pharmaLng);
      if (distance > radius) continue;

      const pharmaId = pharmacy.id || pharmacy._id;
      const isVerified = pharmacy.status === 'verified';
      const isOpen = computeMockOpenState(
        pharmacy.structuredHours as unknown as Record<string, { isOpen?: boolean; openTime?: string; closeTime?: string; is24Hours?: boolean }>
      );

      const stockRaw = localStorage.getItem(`medifind_mock_stock_inventory_${pharmaId}`);
      if (stockRaw) {
        try {
          const records: StockInventoryRecord[] = JSON.parse(stockRaw);
          const matchedRecords = records.filter((r) => {
            const corpus = `${r.medicineName} ${r.genericName} ${r.strength}`.toLowerCase();
            return (
              queryWords.every((w) => corpus.includes(w)) ||
              (medicine && r.medicineId === medicine.id)
            );
          });
          if (matchedRecords.length === 0) {
            continue;
          }
          for (const matched of matchedRecords) {
            results.push({
              id: `res_${pharmaId}_${matched.medicineId}`,
              pharmacyId: pharmaId,
              pharmacyName: pharmacy.name,
              isVerified,
              address: pharmacy.formattedAddress || pharmacy.address,
              phone: pharmacy.phone,
              latitude: pharmaLat,
              longitude: pharmaLng,
              distanceKm: distance,
              isOpen,
              openingHoursText: pharmacy.openingHours || 'Open until 10:00 PM',
              stockStatus: isVerified ? matched.status : 'unverified',
              quantity: matched.quantity,
              price: matched.price,
              notes: matched.notes,
              updatedAt: matched.updatedAt,
              isStale: !!matched.isStale,
              medicineId: matched.medicineId,
              medicineName: matched.medicineName,
              genericName: matched.genericName,
              strength: matched.strength,
              form: matched.form,
              isDemoData: true,
            });
          }
          continue;
        } catch {
          // Fallback below for baseline pharmacies
        }
      }

      if (!BASELINE_PHARMACY_IDS.has(pharmaId) || !isKnownInCatalogue) {
        continue;
      }

      let stockStatus: StockStatus = 'available';
      let quantity = 12;
      let updatedAt = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      let isStale = false;

      if (pharmaId === 'pharma-2') {
        stockStatus = 'low';
        quantity = 4;
        updatedAt = new Date(Date.now() - 34 * 60 * 1000).toISOString();
      } else if (pharmaId === 'pharma-3') {
        stockStatus = 'available';
        quantity = 8;
        updatedAt = new Date(Date.now() - 26 * 3600 * 1000).toISOString();
        isStale = true;
      } else if (pharmaId === 'pharma-unverified-4') {
        stockStatus = 'unverified';
        quantity = 0;
        updatedAt = new Date(Date.now() - 50 * 3600 * 1000).toISOString();
        isStale = true;
      }

      results.push({
        id: `res_${pharmaId}_${medicine?.id || 'med'}`,
        pharmacyId: pharmaId,
        pharmacyName: pharmacy.name,
        isVerified,
        address: pharmacy.formattedAddress || pharmacy.address,
        phone: pharmacy.phone,
        latitude: pharmaLat,
        longitude: pharmaLng,
        distanceKm: distance,
        isOpen,
        openingHoursText: pharmacy.openingHours || 'Open until 10:00 PM',
        stockStatus,
        quantity,
        updatedAt,
        isStale,
        medicineId: medicine?.id || 'med-paracetamol-500',
        medicineName: medicine?.name || 'Paracetamol 500 mg',
        genericName: medicine?.genericName || 'Paracetamol',
        strength: medicine?.strength || '500 mg',
        form: medicine?.form || 'Tablet',
        isDemoData: true,
      });
    }

    // Sort by distance ascending
    results.sort((a, b) => a.distanceKm - b.distanceKm);

    return { medicine, results };
  },

  /**
   * Lists curated medicines in the directory for the Medicine Information section.
   */
  async listAllMedicines(query?: string): Promise<MedicineCatalogueDetails[]> {
    const trimmed = (query || '').trim();

    if (!isMockApiEnabled()) {
      try {
        const response = await api.get('/medicines', {
          params: { q: trimmed || undefined, limit: 200 },
        });
        const rawList = response.data?.data ?? response.data;
        if (!Array.isArray(rawList)) return [];
        return rawList
          .map((item) => normalizeBackendMedicine(item))
          .filter((item): item is MedicineCatalogueDetails => item !== null);
      } catch (err: unknown) {
        throw new Error('Could not retrieve medicine catalogue information.', { cause: err });
      }
    }

    const mockCatalogue = getMockCombinedCatalogue();
    if (!trimmed) return mockCatalogue;
    const words = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
    return mockCatalogue.filter((m) => {
      const target = `${m.name} ${m.genericName} ${m.strength} ${m.category || ''} ${m.manufacturer || ''}`.toLowerCase();
      return words.every((w) => target.includes(w));
    });
  },

  /**
   * Lists pharmacies registered on the platform for the Registered Pharmacies directory.
   */
  async listRegisteredPharmacies(query?: string): Promise<PublicPharmacyProfile[]> {
    const trimmed = (query || '').trim();

    if (!isMockApiEnabled()) {
      try {
        const response = await api.get('/pharmacies', {
          params: { q: trimmed || undefined },
        });
        const rawList = response.data?.data ?? response.data;
        return Array.isArray(rawList) ? rawList : [];
      } catch (err: unknown) {
        throw new Error('Unable to load registered pharmacies directory.', { cause: err });
      }
    }

    let list = getMockAllPharmacies();
    if (trimmed) {
      const q = trimmed.toLowerCase();
      list = list.filter((p) =>
        `${p.name} ${p.address} ${p.formattedAddress} ${p.area || ''} ${p.city || ''}`
          .toLowerCase()
          .includes(q)
      );
    }

    return list.sort((a, b) => {
      if (a.isVerified !== b.isVerified) return a.isVerified ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  },

  /**
   * Loads a single registered pharmacy's public profile and its reported medicine inventory.
   */
  async getRegisteredPharmacyProfile(
    pharmacyId: string
  ): Promise<PublicPharmacyProfileDetail | null> {
    const id = pharmacyId.trim();
    if (!id) return null;

    if (!isMockApiEnabled()) {
      try {
        const response = await api.get(`/pharmacies/${encodeURIComponent(id)}`);
        const payload = response.data?.data ?? response.data;
        if (payload?.pharmacy) {
          return {
            pharmacy: payload.pharmacy,
            inventory: Array.isArray(payload.inventory) ? payload.inventory : [],
          };
        }
        return null;
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response?.status === 404) {
          return null;
        }
        throw new Error('Unable to load pharmacy profile details.', { cause: err });
      }
    }

    const pharmacy = getMockAllPharmacies().find((p) => p.id === id);
    if (!pharmacy) return null;

    const inventory: PublicPharmacyInventoryItem[] = [];
    try {
      const stockRaw = localStorage.getItem(`medifind_mock_stock_inventory_${id}`);
      if (stockRaw) {
        const parsed: StockInventoryRecord[] = JSON.parse(stockRaw);
        for (const r of parsed) {
          inventory.push({
            medicineId: r.medicineId,
            medicineName: r.medicineName,
            genericName: r.genericName,
            strength: r.strength,
            form: r.form,
            stockStatus: r.status,
            quantity: r.quantity,
            price: r.price,
            notes: r.notes,
            updatedAt: r.updatedAt,
            isStale: !!r.isStale,
          });
        }
      }
    } catch {
      // Fallback to seeded demo inventory below
    }

    if (inventory.length === 0) {
      const baseTime = Date.now() - 18 * 60 * 1000;
      const sampleMeds = MASTER_MEDICINE_CATALOGUE.slice(0, 5);
      sampleMeds.forEach((m, idx) => {
        const status: StockStatus =
          !pharmacy.isVerified
            ? 'unverified'
            : idx % 3 === 1
              ? 'low'
              : 'available';
        inventory.push({
          medicineId: m.id,
          medicineName: m.name,
          genericName: m.genericName,
          strength: m.strength,
          form: m.form,
          stockStatus: status,
          quantity: status === 'available' ? 14 : status === 'low' ? 3 : 0,
          updatedAt: new Date(baseTime - idx * 14 * 60 * 1000).toISOString(),
          isStale: !pharmacy.isVerified,
        });
      });
    }

    return { pharmacy, inventory };
  },
};

