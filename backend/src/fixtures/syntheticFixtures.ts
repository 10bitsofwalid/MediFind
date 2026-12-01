// backend/src/fixtures/syntheticFixtures.ts
import type {
  LocationGeoJSON,
  Pharmacy,
  PharmacyApplicationPayload,
  PharmacyApplicationResponse,
  WeeklyHours,
} from '../types/pharmacy';
import type {
  Medicine,
  StockHistoryRecord,
  StockInventoryRecord,
} from '../types/stock';
import { createDefaultWeeklyHours, formatWeeklyHours } from '../validation/commonValidators';

export const SYNTHETIC_AVAILABILITY_LABEL =
  'Synthetic Demo Data — Not Verified Live Pharmacy Stock';

export const SYNTHETIC_DATASET_MANIFEST = {
  datasetName: 'medifind-staging-synthetic-fixtures',
  version: '1.0.0',
  defaultBatchId: 'medifind-staging-demo-v1',
  availabilityLabel: SYNTHETIC_AVAILABILITY_LABEL,
  expectedCounts: {
    users: 3,
    pharmacies: 1,
    pharmacyapplications: 1,
    medicines: 5,
    stocks: 5,
    stockhistories: 3,
    systemsettings: 1,
    total: 19,
  },
} as const;

export const syntheticDemoAccountProfiles = {
  customer: {
    name: 'C. Demo Customer (Synthetic)',
    email: 'demo.customer@medifind.example',
    phone: '+8801700000100',
    role: 'CUSTOMER' as const,
  },
  verifiedOwner: {
    name: 'A. Demo Pharmacist (Synthetic)',
    email: 'demo.owner@medifind.example',
    phone: '+8801700000101',
    role: 'PHARMACY' as const,
  },
  pendingOwner: {
    name: 'B. Demo Applicant (Synthetic)',
    email: 'demo.pending.owner@medifind.example',
    phone: '+8801700000102',
    role: 'PHARMACY' as const,
  },
  optionalAdmin: {
    name: 'S. Demo Reviewer (Synthetic)',
    email: 'demo.admin@medifind.example',
    phone: '+8801700000109',
    role: 'ADMIN' as const,
  },
};

/**
 * Standard weekly operating hours fixture.
 */
export const syntheticWeeklyHours: WeeklyHours = createDefaultWeeklyHours();

/**
 * 24/7 round-the-clock weekly operating hours fixture.
 */
export const synthetic24HourWeeklyHours: WeeklyHours = {
  monday: { isOpen: true, openTime: '00:00', closeTime: '23:59', is24Hours: true },
  tuesday: { isOpen: true, openTime: '00:00', closeTime: '23:59', is24Hours: true },
  wednesday: { isOpen: true, openTime: '00:00', closeTime: '23:59', is24Hours: true },
  thursday: { isOpen: true, openTime: '00:00', closeTime: '23:59', is24Hours: true },
  friday: { isOpen: true, openTime: '00:00', closeTime: '23:59', is24Hours: true },
  saturday: { isOpen: true, openTime: '00:00', closeTime: '23:59', is24Hours: true },
  sunday: { isOpen: true, openTime: '00:00', closeTime: '23:59', is24Hours: true },
};

/**
 * Synthetic Dhanmondi test-zone GeoJSON location.
 */
export const syntheticDhakaLocation: LocationGeoJSON = {
  type: 'Point',
  coordinates: [90.3760, 23.7465], // [longitude, latitude]
};

/**
 * Synthetic Mirpur test-zone GeoJSON location.
 */
export const syntheticMirpurTestLocation: LocationGeoJSON = {
  type: 'Point',
  coordinates: [90.3687, 23.8069],
};

/**
 * Synthetic Pharmacy Application Payload (Verified Demo Establishment Fixture).
 */
export const syntheticPharmacyApplicationPayload: PharmacyApplicationPayload = {
  name: 'Beacon Sandbox Apothecary [SYNTHETIC DEMO]',
  ownerName: 'A. Demo Pharmacist (Synthetic)',
  phone: '+8801700000101',
  email: 'demo.owner@medifind.example',
  streetAddress: 'Plot 01, Synthetic Fixture Lane, Demo Sector',
  city: 'Dhaka',
  area: 'Dhanmondi',
  postalCode: '1200',
  formattedAddress: 'Plot 01, Synthetic Fixture Lane, Demo Sector, Dhaka - 1200',
  licenseNo: 'SYNTH-DEMO-LIC-0001',
  issuingAuthority: 'Synthetic Demo Licensing Authority (Fixture Only)',
  licenseExpiryDate: '2028-12-31',
  licenseType: 'Synthetic Demo Licence (Fixture)',
  latitude: 23.7465,
  longitude: 90.3760,
  location: syntheticDhakaLocation,
  openingHours: formatWeeklyHours(syntheticWeeklyHours),
  structuredHours: syntheticWeeklyHours,
  notes: 'Synthetic demonstration pharmacy fixture with temperature-controlled storage.',
};

/**
 * Synthetic Pending Application Payload (Pending Admin Review Fixture).
 */
export const syntheticPendingPharmacyApplicationPayload: PharmacyApplicationPayload = {
  name: 'Harbor Sandbox Dispensary [SYNTHETIC PENDING]',
  ownerName: 'B. Demo Applicant (Synthetic)',
  phone: '+8801700000102',
  email: 'demo.pending.owner@medifind.example',
  streetAddress: 'Plot 02, Synthetic Fixture Court, Demo Sector',
  city: 'Dhaka',
  area: 'Mirpur',
  postalCode: '1210',
  formattedAddress: 'Plot 02, Synthetic Fixture Court, Demo Sector, Dhaka - 1210',
  licenseNo: 'SYNTH-DEMO-LIC-0002',
  issuingAuthority: 'Synthetic Demo Licensing Authority (Fixture Only)',
  licenseExpiryDate: '2027-06-30',
  licenseType: 'Synthetic Demo Licence (Fixture)',
  latitude: 23.8069,
  longitude: 90.3687,
  location: syntheticMirpurTestLocation,
  openingHours: formatWeeklyHours(syntheticWeeklyHours),
  structuredHours: syntheticWeeklyHours,
  notes: 'Synthetic pending application fixture for administrator verification walkthrough.',
};

/**
 * Synthetic Pending Application Response.
 */
export const syntheticPendingApplication: PharmacyApplicationResponse = {
  applicationId: 'app_673e1a0b1234567890abcdef',
  pharmacyId: 'ph_673e1a0b1234567890fedcba',
  status: 'pending',
  submittedAt: '2026-11-19T06:00:00.000Z',
  message: 'Pharmacy application submitted successfully and is pending administrator review.',
  data: syntheticPharmacyApplicationPayload,
  isSynthetic: true,
  isDemoData: true,
  demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
  seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
  isLiveStock: false,
  dataSource: 'synthetic_demo',
  availabilityLabel: SYNTHETIC_AVAILABILITY_LABEL,
};

/**
 * Synthetic Rejected Application Response.
 */
export const syntheticRejectedApplication: PharmacyApplicationResponse = {
  applicationId: 'app_673e1a0b1234567890rejected',
  pharmacyId: 'ph_673e1a0b1234567890rejected',
  status: 'rejected',
  submittedAt: '2026-11-17T09:30:00.000Z',
  message: 'Pharmacy application requires revision before approval can be granted.',
  data: {
    ...syntheticPharmacyApplicationPayload,
    name: 'Meadow Sandbox Dispensary [SYNTHETIC REJECTED]',
    ownerName: 'R. Demo Rejected Applicant (Synthetic)',
    phone: '+8801700000103',
    email: 'demo.rejected.owner@medifind.example',
    licenseNo: 'SYNTH-DEMO-LIC-0003',
  },
  verificationReason: 'Synthetic fixture rejection: uploaded demo licence scan requires clearer resolution.',
  decisionReason: 'Synthetic fixture rejection: uploaded demo licence scan requires clearer resolution.',
  nextStep: 'Please upload a clear synthetic fixture PDF and resubmit.',
  isSynthetic: true,
  isDemoData: true,
  demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
  seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
  isLiveStock: false,
  dataSource: 'synthetic_demo',
  availabilityLabel: SYNTHETIC_AVAILABILITY_LABEL,
};

/**
 * Synthetic Verified Pharmacy Profile.
 */
export const syntheticVerifiedPharmacy: Pharmacy = {
  _id: '673e1a0b1234567890fedcba',
  id: '673e1a0b1234567890fedcba',
  ownerId: '673e1a0b1234567890111111',
  name: 'Beacon Sandbox Apothecary [SYNTHETIC DEMO]',
  ownerName: 'A. Demo Pharmacist (Synthetic)',
  phone: '+8801700000101',
  email: 'demo.owner@medifind.example',
  address: 'Plot 01, Synthetic Fixture Lane, Demo Sector, Dhaka - 1200',
  streetAddress: 'Plot 01, Synthetic Fixture Lane, Demo Sector',
  city: 'Dhaka',
  area: 'Dhanmondi',
  postalCode: '1200',
  formattedAddress: 'Plot 01, Synthetic Fixture Lane, Demo Sector, Dhaka - 1200',
  licenseNo: 'SYNTH-DEMO-LIC-0001',
  issuingAuthority: 'Synthetic Demo Licensing Authority (Fixture Only)',
  licenseExpiryDate: '2028-12-31',
  licenseType: 'Synthetic Demo Licence (Fixture)',
  location: syntheticDhakaLocation,
  latitude: 23.7465,
  longitude: 90.3760,
  openingHours: formatWeeklyHours(syntheticWeeklyHours),
  structuredHours: syntheticWeeklyHours,
  status: 'verified',
  verificationReason: 'Synthetic fixture verified for staging walkthrough.',
  decisionReason: 'Synthetic fixture verified for staging walkthrough.',
  isSynthetic: true,
  isDemoData: true,
  demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
  seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
  isLiveStock: false,
  dataSource: 'synthetic_demo',
  availabilityLabel: SYNTHETIC_AVAILABILITY_LABEL,
  createdAt: '2026-11-15T08:00:00.000Z',
  updatedAt: '2026-11-19T06:30:00.000Z',
};

/**
 * Synthetic Suspended Pharmacy Profile.
 */
export const syntheticSuspendedPharmacy: Pharmacy = {
  _id: '673e1a0b1234567890suspended',
  id: '673e1a0b1234567890suspended',
  ownerId: '673e1a0b1234567890222222',
  name: 'Summit Sandbox Chemist [SYNTHETIC SUSPENDED]',
  ownerName: 'D. Demo Suspended Owner (Synthetic)',
  phone: '+8801700000104',
  email: 'demo.suspended.owner@medifind.example',
  address: 'Plot 04, Synthetic Fixture Way, Demo Sector, Dhaka - 1210',
  streetAddress: 'Plot 04, Synthetic Fixture Way, Demo Sector',
  city: 'Dhaka',
  area: 'Mirpur',
  postalCode: '1210',
  formattedAddress: 'Plot 04, Synthetic Fixture Way, Demo Sector, Dhaka - 1210',
  licenseNo: 'SYNTH-DEMO-LIC-0004',
  issuingAuthority: 'Synthetic Demo Licensing Authority (Fixture Only)',
  location: syntheticMirpurTestLocation,
  latitude: 23.8069,
  longitude: 90.3687,
  openingHours: 'Mon-Sun: 09:00 - 23:00',
  status: 'suspended',
  verificationReason: 'Synthetic fixture suspension pending staged compliance review.',
  decisionReason: 'Synthetic fixture suspension pending staged compliance review.',
  nextStep: 'Contact synthetic demo compliance at compliance@medifind.example.',
  isSynthetic: true,
  isDemoData: true,
  demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
  seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
  isLiveStock: false,
  dataSource: 'synthetic_demo',
  availabilityLabel: SYNTHETIC_AVAILABILITY_LABEL,
  createdAt: '2026-11-10T10:00:00.000Z',
  updatedAt: '2026-11-18T14:20:00.000Z',
};

/**
 * Curated synthetic medicines for development and staging.
 */
export const syntheticMedicines: Medicine[] = [
  {
    id: 'med_paracetamol_500',
    name: 'Napa Extra',
    genericName: 'Paracetamol + Caffeine',
    strength: '500 mg + 65 mg',
    form: 'Tablet',
    manufacturer: 'Synthetic Pharma Fixture Co.',
    description: 'Relief of mild to moderate pain including headache, migraine, toothache, and fever.',
    prescriptionRequired: false,
    active: true,
    isSynthetic: true,
    isDemoData: true,
    demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
    seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
  },
  {
    id: 'med_omeprazole_20',
    name: 'Seclo 20',
    genericName: 'Omeprazole',
    strength: '20 mg',
    form: 'Capsule',
    manufacturer: 'Synthetic Pharma Fixture Co.',
    description: 'Proton pump inhibitor for gastric ulcers, GERD, and hypersecretory conditions.',
    prescriptionRequired: false,
    active: true,
    isSynthetic: true,
    isDemoData: true,
    demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
    seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
  },
  {
    id: 'med_amoxicillin_500',
    name: 'Moxacil 500',
    genericName: 'Amoxicillin Trihydrate',
    strength: '500 mg',
    form: 'Capsule',
    manufacturer: 'Synthetic Pharma Fixture Co.',
    description: 'Broad-spectrum antibiotic for bacterial infections of ear, nose, throat, and chest.',
    prescriptionRequired: true,
    active: true,
    isSynthetic: true,
    isDemoData: true,
    demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
    seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
  },
  {
    id: 'med_azithromycin_500',
    name: 'Zimax 500',
    genericName: 'Azithromycin',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'Synthetic Pharma Fixture Co.',
    description: 'Macrolide antibiotic for upper and lower respiratory tract infections.',
    prescriptionRequired: true,
    active: true,
    isSynthetic: true,
    isDemoData: true,
    demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
    seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
  },
  {
    id: 'med_metformin_500',
    name: 'Comet 500',
    genericName: 'Metformin Hydrochloride',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'Synthetic Pharma Fixture Co.',
    description: 'Antidiabetic medication for glycemic control in type 2 diabetes mellitus.',
    prescriptionRequired: true,
    active: true,
    isSynthetic: true,
    isDemoData: true,
    demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
    seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
  },
];

/**
 * Synthetic stock items covering Available, Low, Out of Stock, Stale, and Unverified states.
 */
export const syntheticStockItems: StockInventoryRecord[] = [
  {
    stockId: 'stk_001_napa',
    pharmacyId: '673e1a0b1234567890fedcba',
    medicineId: 'med_paracetamol_500',
    medicineName: 'Napa Extra',
    genericName: 'Paracetamol + Caffeine',
    strength: '500 mg + 65 mg',
    form: 'Tablet',
    manufacturer: 'Synthetic Pharma Fixture Co.',
    prescriptionRequired: false,
    status: 'available',
    quantity: 150,
    price: 3.5,
    notes: 'Synthetic demo stock: fresh available batch.',
    updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(), // 2 hours ago (fresh)
    isStale: false,
    freshness: 'fresh',
    isSynthetic: true,
    isDemoData: true,
    demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
    seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
    isLiveStock: false,
    dataSource: 'synthetic_demo',
    availabilityLabel: SYNTHETIC_AVAILABILITY_LABEL,
  },
  {
    stockId: 'stk_002_seclo',
    pharmacyId: '673e1a0b1234567890fedcba',
    medicineId: 'med_omeprazole_20',
    medicineName: 'Seclo 20',
    genericName: 'Omeprazole',
    strength: '20 mg',
    form: 'Capsule',
    manufacturer: 'Synthetic Pharma Fixture Co.',
    prescriptionRequired: false,
    status: 'low',
    quantity: 8,
    price: 7.0,
    notes: 'Synthetic demo stock: low stock warning state.',
    updatedAt: new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(), // 4 hours ago (fresh)
    isStale: false,
    freshness: 'fresh',
    isSynthetic: true,
    isDemoData: true,
    demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
    seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
    isLiveStock: false,
    dataSource: 'synthetic_demo',
    availabilityLabel: SYNTHETIC_AVAILABILITY_LABEL,
  },
  {
    stockId: 'stk_003_moxacil',
    pharmacyId: '673e1a0b1234567890fedcba',
    medicineId: 'med_amoxicillin_500',
    medicineName: 'Moxacil 500',
    genericName: 'Amoxicillin Trihydrate',
    strength: '500 mg',
    form: 'Capsule',
    manufacturer: 'Synthetic Pharma Fixture Co.',
    prescriptionRequired: true,
    status: 'out',
    quantity: 0,
    price: 10.0,
    notes: 'Synthetic demo stock: out-of-stock state.',
    updatedAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(), // 6 hours ago
    isStale: false,
    freshness: 'fresh',
    isSynthetic: true,
    isDemoData: true,
    demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
    seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
    isLiveStock: false,
    dataSource: 'synthetic_demo',
    availabilityLabel: SYNTHETIC_AVAILABILITY_LABEL,
  },
  {
    stockId: 'stk_004_zimax_stale',
    pharmacyId: '673e1a0b1234567890fedcba',
    medicineId: 'med_azithromycin_500',
    medicineName: 'Zimax 500',
    genericName: 'Azithromycin',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'Synthetic Pharma Fixture Co.',
    prescriptionRequired: true,
    status: 'available',
    quantity: 35,
    price: 35.0,
    notes: 'Synthetic demo stock: stale (>24h) requiring reconfirmation.',
    updatedAt: new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString(), // 30 hours ago (stale > 24h)
    isStale: true,
    freshness: 'stale',
    isSynthetic: true,
    isDemoData: true,
    demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
    seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
    isLiveStock: false,
    dataSource: 'synthetic_demo',
    availabilityLabel: SYNTHETIC_AVAILABILITY_LABEL,
  },
  {
    stockId: 'stk_005_comet_unverified',
    pharmacyId: '673e1a0b1234567890fedcba',
    medicineId: 'med_metformin_500',
    medicineName: 'Comet 500',
    genericName: 'Metformin Hydrochloride',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'Synthetic Pharma Fixture Co.',
    prescriptionRequired: true,
    status: 'unverified',
    quantity: 20,
    price: 5.0,
    notes: 'Synthetic demo stock: unverified discrepancy state pending recheck.',
    updatedAt: new Date(Date.now() - 10 * 60 * 60 * 1000).toISOString(),
    isStale: false,
    freshness: 'fresh',
    isSynthetic: true,
    isDemoData: true,
    demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
    seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
    isLiveStock: false,
    dataSource: 'synthetic_demo',
    availabilityLabel: SYNTHETIC_AVAILABILITY_LABEL,
  },
];

/**
 * Synthetic Stock History Audit Trail.
 */
export const syntheticStockHistory: StockHistoryRecord[] = [
  {
    historyId: 'hist_001_create',
    stockId: 'stk_001_napa',
    pharmacyId: '673e1a0b1234567890fedcba',
    medicineId: 'med_paracetamol_500',
    oldStatus: null,
    newStatus: 'available',
    oldQuantity: null,
    newQuantity: 100,
    changedBy: '673e1a0b1234567890111111',
    changedByName: 'A. Demo Pharmacist (Synthetic)',
    changedAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
    isSynthetic: true,
    isDemoData: true,
    demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
    seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
  },
  {
    historyId: 'hist_002_restock',
    stockId: 'stk_001_napa',
    pharmacyId: '673e1a0b1234567890fedcba',
    medicineId: 'med_paracetamol_500',
    oldStatus: 'available',
    newStatus: 'available',
    oldQuantity: 100,
    newQuantity: 150,
    changedBy: '673e1a0b1234567890111111',
    changedByName: 'A. Demo Pharmacist (Synthetic)',
    changedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    isSynthetic: true,
    isDemoData: true,
    demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
    seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
  },
  {
    historyId: 'hist_003_seclo_low',
    stockId: 'stk_002_seclo',
    pharmacyId: '673e1a0b1234567890fedcba',
    medicineId: 'med_omeprazole_20',
    oldStatus: 'available',
    newStatus: 'low',
    oldQuantity: 40,
    newQuantity: 8,
    changedBy: '673e1a0b1234567890111111',
    changedByName: 'A. Demo Pharmacist (Synthetic)',
    changedAt: new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(),
    isSynthetic: true,
    isDemoData: true,
    demoSeedBatchId: SYNTHETIC_DATASET_MANIFEST.defaultBatchId,
    seedVersion: SYNTHETIC_DATASET_MANIFEST.version,
  },
];
