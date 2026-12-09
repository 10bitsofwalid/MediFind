// frontend/src/services/mockSeedData.ts
import type {
  PharmacyApplicationPayload,
  PharmacyApplicationResponse,
  WeeklyHours,
  VerificationStatus,
} from '../types/pharmacy';
import type { User } from '../types/auth';
import type { StockInventoryRecord, StockHistoryRecord } from '../types/medicine';

export const MOCK_SEED_VERSION = '2026-12-09-15pharmacies-v1';
const MOCK_SEED_VERSION_KEY = 'medifind_mock_seed_version';
const MOCK_USERS_KEY = 'medifind_mock_users';
const MOCK_APP_PREFIX = 'medifind_mock_pharmacy_application';
const MOCK_STOCK_PREFIX = 'medifind_mock_stock_inventory';
const MOCK_HISTORY_PREFIX = 'medifind_mock_stock_history';

export interface SeededPharmacyCredential {
  user: User;
  password: string;
  application: PharmacyApplicationResponse;
  stocks: StockInventoryRecord[];
}

const STANDARD_WEEKLY_HOURS: WeeklyHours = {
  monday: { isOpen: true, openTime: '08:30', closeTime: '22:30', is24Hours: false },
  tuesday: { isOpen: true, openTime: '08:30', closeTime: '22:30', is24Hours: false },
  wednesday: { isOpen: true, openTime: '08:30', closeTime: '22:30', is24Hours: false },
  thursday: { isOpen: true, openTime: '08:30', closeTime: '22:30', is24Hours: false },
  friday: { isOpen: true, openTime: '14:00', closeTime: '22:00', is24Hours: false },
  saturday: { isOpen: true, openTime: '08:30', closeTime: '22:30', is24Hours: false },
  sunday: { isOpen: true, openTime: '08:30', closeTime: '22:30', is24Hours: false },
};

const EXTENDED_WEEKLY_HOURS: WeeklyHours = {
  monday: { isOpen: true, openTime: '08:00', closeTime: '23:00', is24Hours: false },
  tuesday: { isOpen: true, openTime: '08:00', closeTime: '23:00', is24Hours: false },
  wednesday: { isOpen: true, openTime: '08:00', closeTime: '23:00', is24Hours: false },
  thursday: { isOpen: true, openTime: '08:00', closeTime: '23:00', is24Hours: false },
  friday: { isOpen: true, openTime: '09:00', closeTime: '23:00', is24Hours: false },
  saturday: { isOpen: true, openTime: '08:00', closeTime: '23:00', is24Hours: false },
  sunday: { isOpen: true, openTime: '08:00', closeTime: '23:00', is24Hours: false },
};

const ROUND_THE_CLOCK_HOURS: WeeklyHours = {
  monday: { isOpen: true, openTime: '00:00', closeTime: '23:59', is24Hours: true },
  tuesday: { isOpen: true, openTime: '00:00', closeTime: '23:59', is24Hours: true },
  wednesday: { isOpen: true, openTime: '00:00', closeTime: '23:59', is24Hours: true },
  thursday: { isOpen: true, openTime: '00:00', closeTime: '23:59', is24Hours: true },
  friday: { isOpen: true, openTime: '00:00', closeTime: '23:59', is24Hours: true },
  saturday: { isOpen: true, openTime: '00:00', closeTime: '23:59', is24Hours: true },
  sunday: { isOpen: true, openTime: '00:00', closeTime: '23:59', is24Hours: true },
};

function formatHoursSummary(hours: WeeklyHours, fallback: string): string {
  if (hours.monday.is24Hours) {
    return 'Mon-Sun: 24 Hours';
  }
  return fallback;
}

interface CatalogueSeedMeta {
  medicineId: string;
  medicineName: string;
  genericName: string;
  strength: string;
  form: string;
  manufacturer: string;
  prescriptionRequired: boolean;
}

const MEDS: Record<string, CatalogueSeedMeta> = {
  napaExtra: {
    medicineId: 'med_001',
    medicineName: 'Napa Extra 500 mg tablet',
    genericName: 'Paracetamol + Caffeine',
    strength: '500 mg + 65 mg',
    form: 'Tablet',
    manufacturer: 'Beximco Pharmaceuticals Ltd.',
    prescriptionRequired: false,
  },
  paracetamol: {
    medicineId: 'med-paracetamol-500',
    medicineName: 'Paracetamol 500 mg tablet',
    genericName: 'Paracetamol',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'Square Pharmaceuticals Ltd.',
    prescriptionRequired: false,
  },
  panadol: {
    medicineId: 'med-panadol-500',
    medicineName: 'Panadol 500 mg tablet',
    genericName: 'Paracetamol',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'GSK Consumer Healthcare',
    prescriptionRequired: false,
  },
  amoxicillin: {
    medicineId: 'med-amoxicillin-500',
    medicineName: 'Amoxicillin 500 mg capsule',
    genericName: 'Amoxicillin',
    strength: '500 mg',
    form: 'Capsule',
    manufacturer: 'Beximco Pharma',
    prescriptionRequired: true,
  },
  cetirizine: {
    medicineId: 'med-cetirizine-10',
    medicineName: 'Cetirizine 10 mg tablet',
    genericName: 'Cetirizine Hydrochloride',
    strength: '10 mg',
    form: 'Tablet',
    manufacturer: 'Incepta Pharmaceuticals Ltd.',
    prescriptionRequired: false,
  },
  seclo: {
    medicineId: 'med-seclo-20',
    medicineName: 'Seclo 20 mg capsule',
    genericName: 'Omeprazole',
    strength: '20 mg',
    form: 'Capsule',
    manufacturer: 'Square Pharmaceuticals Ltd.',
    prescriptionRequired: false,
  },
  azithrocin: {
    medicineId: 'med-azithrocin-500',
    medicineName: 'Azithrocin 500 mg tablet',
    genericName: 'Azithromycin',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'Aristopharma Ltd.',
    prescriptionRequired: true,
  },
  ibuprofen: {
    medicineId: 'med-ibuprofen-200',
    medicineName: 'Ibuprofen 200 mg tablet',
    genericName: 'Ibuprofen',
    strength: '200 mg',
    form: 'Tablet',
    manufacturer: 'Renata Limited',
    prescriptionRequired: false,
  },
  vitaminD: {
    medicineId: 'med-vitamin-d-1000',
    medicineName: 'Vitamin D3 1000 IU capsule',
    genericName: 'Cholecalciferol',
    strength: '1000 IU',
    form: 'Capsule',
    manufacturer: 'Healthcare Pharmaceuticals Ltd.',
    prescriptionRequired: false,
  },
  napa500: {
    medicineId: 'med_napa_500',
    medicineName: 'Napa 500 mg tablet',
    genericName: 'Paracetamol',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'Beximco Pharmaceuticals Ltd.',
    prescriptionRequired: false,
  },
  ace500: {
    medicineId: 'med_ace_500',
    medicineName: 'Ace 500 mg tablet',
    genericName: 'Paracetamol',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'Square Pharmaceuticals PLC',
    prescriptionRequired: false,
  },
  fexo120: {
    medicineId: 'med_fexo_120',
    medicineName: 'Fexo 120 mg tablet',
    genericName: 'Fexofenadine Hydrochloride',
    strength: '120 mg',
    form: 'Tablet',
    manufacturer: 'Square Pharmaceuticals PLC',
    prescriptionRequired: false,
  },
  monas10: {
    medicineId: 'med_monas_10',
    medicineName: 'Monas 10 mg tablet',
    genericName: 'Montelukast',
    strength: '10 mg',
    form: 'Tablet',
    manufacturer: 'ACME Laboratories Ltd.',
    prescriptionRequired: true,
  },
  sergel20: {
    medicineId: 'med_sergel_20',
    medicineName: 'Sergel 20 mg capsule',
    genericName: 'Esomeprazole',
    strength: '20 mg',
    form: 'Capsule',
    manufacturer: 'Healthcare Pharmaceuticals Ltd.',
    prescriptionRequired: false,
  },
  losectil20: {
    medicineId: 'med_losectil_20',
    medicineName: 'Losectil 20 mg capsule',
    genericName: 'Omeprazole',
    strength: '20 mg',
    form: 'Capsule',
    manufacturer: 'Eskayef Pharmaceuticals Ltd.',
    prescriptionRequired: false,
  },
  ceevit250: {
    medicineId: 'med_ceevit_250',
    medicineName: 'Ceevit 250 mg chewable tablet',
    genericName: 'Ascorbic Acid (Vitamin C)',
    strength: '250 mg',
    form: 'Chewable Tablet',
    manufacturer: 'Square Pharmaceuticals PLC',
    prescriptionRequired: false,
  },
  orsaline: {
    medicineId: 'med_ors_saline',
    medicineName: 'ORSaline-N 10.25 g sachet',
    genericName: 'Oral Rehydration Salts',
    strength: '10.25 g',
    form: 'Sachet',
    manufacturer: 'SMC Enterprise Ltd.',
    prescriptionRequired: false,
  },
  entacyd: {
    medicineId: 'med_antacid_plus',
    medicineName: 'Entacyd Plus chewable tablet',
    genericName: 'Aluminium Hydroxide + Magnesium Hydroxide + Simethicone',
    strength: '400 mg + 400 mg + 30 mg',
    form: 'Chewable Tablet',
    manufacturer: 'Square Pharmaceuticals PLC',
    prescriptionRequired: false,
  },
  ciprocin500: {
    medicineId: 'med_ciprocin_500',
    medicineName: 'Ciprocin 500 mg tablet',
    genericName: 'Ciprofloxacin',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'Square Pharmaceuticals PLC',
    prescriptionRequired: true,
  },
  amdocal5: {
    medicineId: 'med_amlodipine_5',
    medicineName: 'Amdocal 5 mg tablet',
    genericName: 'Amlodipine',
    strength: '5 mg',
    form: 'Tablet',
    manufacturer: 'Beximco Pharmaceuticals Ltd.',
    prescriptionRequired: true,
  },
  atova10: {
    medicineId: 'med_atorvastatin_10',
    medicineName: 'Atova 10 mg tablet',
    genericName: 'Atorvastatin',
    strength: '10 mg',
    form: 'Tablet',
    manufacturer: 'Incepta Pharmaceuticals Ltd.',
    prescriptionRequired: true,
  },
  comet500: {
    medicineId: 'med_metformin_500',
    medicineName: 'Comet 500 mg tablet',
    genericName: 'Metformin Hydrochloride',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'Square Pharmaceuticals PLC',
    prescriptionRequired: true,
  },
};

function makeStock(
  pharmacyId: string,
  ownerId: string,
  ownerName: string,
  med: CatalogueSeedMeta,
  status: 'available' | 'low' | 'out',
  quantity: number,
  price: number,
  hoursAgo: number,
  notes: string
): StockInventoryRecord {
  const isStale = hoursAgo >= 24;
  return {
    stockId: `stk_${pharmacyId}_${med.medicineId}`,
    pharmacyId,
    medicineId: med.medicineId,
    medicineName: med.medicineName,
    genericName: med.genericName,
    strength: med.strength,
    form: med.form,
    manufacturer: med.manufacturer,
    prescriptionRequired: med.prescriptionRequired,
    status,
    quantity,
    price,
    notes,
    updatedAt: new Date(Date.now() - hoursAgo * 60 * 60 * 1000).toISOString(),
    isStale,
    freshness: isStale ? 'stale' : 'fresh',
    updatedBy: ownerId,
    updatedByName: ownerName,
  };
}

interface PharmacySeedInput {
  userId: string;
  pharmacyId: string;
  applicationId: string;
  name: string;
  ownerName: string;
  phone: string;
  email: string;
  password: string;
  streetAddress: string;
  area: string;
  city: string;
  postalCode: string;
  latitude: number;
  longitude: number;
  licenseNo: string;
  issuingAuthority: string;
  licenseExpiryDate: string;
  licenseType: string;
  structuredHours: WeeklyHours;
  hoursLabel: string;
  status: VerificationStatus;
  verificationReason?: string;
  decisionReason?: string;
  nextStep?: string;
  notes?: string;
  submittedHoursAgo: number;
  medicines: Array<{
    med: CatalogueSeedMeta;
    status: 'available' | 'low' | 'out';
    quantity: number;
    price: number;
    hoursAgo: number;
    notes: string;
  }>;
}

const PHARMACY_SEEDS: PharmacySeedInput[] = [
  {
    userId: 'owner_pharma_1',
    pharmacyId: 'pharma-1',
    applicationId: 'app_pharma_1',
    name: 'Green Cross Pharmacy',
    ownerName: 'Dr. Arifur Rahman',
    phone: '+8801711000001',
    email: 'greencross@medifind.bd',
    password: 'GreenCross#2026',
    streetAddress: '14 Lake Road',
    area: 'Dhanmondi',
    city: 'Dhaka',
    postalCode: '1205',
    latitude: 23.7461,
    longitude: 90.3742,
    licenseNo: 'DGDA-DH-48912',
    issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
    licenseExpiryDate: '2029-06-30',
    licenseType: 'Model Pharmacy Licence',
    structuredHours: EXTENDED_WEEKLY_HOURS,
    hoursLabel: 'Mon-Sun: 08:00 - 23:00',
    status: 'verified',
    verificationReason: 'DGDA Model Pharmacy licence and cold-chain storage verified.',
    decisionReason: 'DGDA Model Pharmacy licence and cold-chain storage verified.',
    nextStep: 'Pharmacy listing is verified and eligible for public medicine availability reporting.',
    notes: 'Full-service retail & model pharmacy near Dhanmondi Lake.',
    submittedHoursAgo: 240,
    medicines: [
      { med: MEDS.paracetamol, status: 'available', quantity: 220, price: 1.5, hoursAgo: 1, notes: 'Fresh Square batch available.' },
      { med: MEDS.napaExtra, status: 'available', quantity: 160, price: 3.5, hoursAgo: 2, notes: 'Over-the-counter blister strips ready.' },
      { med: MEDS.seclo, status: 'available', quantity: 95, price: 7.0, hoursAgo: 3, notes: 'In stock at front counter.' },
      { med: MEDS.amoxicillin, status: 'available', quantity: 60, price: 10.0, hoursAgo: 4, notes: 'Prescription required at dispensing desk.' },
      { med: MEDS.cetirizine, status: 'available', quantity: 120, price: 3.0, hoursAgo: 2, notes: 'Available.' },
      { med: MEDS.azithrocin, status: 'low', quantity: 9, price: 35.0, hoursAgo: 5, notes: 'Low stock — restock expected tomorrow.' },
      { med: MEDS.vitaminD, status: 'available', quantity: 75, price: 18.0, hoursAgo: 3, notes: 'Stored below 25°C.' },
    ],
  },
  {
    userId: 'owner_pharma_2',
    pharmacyId: 'pharma-2',
    applicationId: 'app_pharma_2',
    name: 'CarePoint Pharmacy',
    ownerName: 'Md. Tareq Rahman',
    phone: '+8801711000002',
    email: 'carepoint@medifind.bd',
    password: 'CarePoint#2026',
    streetAddress: '28 Road 7A',
    area: 'Kalabagan',
    city: 'Dhaka',
    postalCode: '1205',
    latitude: 23.7505,
    longitude: 90.3795,
    licenseNo: 'DGDA-DH-51204',
    issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
    licenseExpiryDate: '2028-11-30',
    licenseType: 'Retail Drug Licence (Form 24)',
    structuredHours: STANDARD_WEEKLY_HOURS,
    hoursLabel: 'Mon-Sun: 08:30 - 22:30',
    status: 'verified',
    verificationReason: 'Verified retail pharmacy licence and premise inspection passed.',
    decisionReason: 'Verified retail pharmacy licence and premise inspection passed.',
    nextStep: 'Pharmacy listing is verified and eligible for public medicine availability reporting.',
    notes: 'Community pharmacy serving Kalabagan and North Dhanmondi.',
    submittedHoursAgo: 210,
    medicines: [
      { med: MEDS.paracetamol, status: 'low', quantity: 12, price: 1.5, hoursAgo: 1, notes: 'Low shelf stock — reorder arriving tomorrow.' },
      { med: MEDS.napa500, status: 'available', quantity: 240, price: 1.2, hoursAgo: 2, notes: 'Fresh Beximco batch in stock.' },
      { med: MEDS.seclo, status: 'available', quantity: 90, price: 7.0, hoursAgo: 3, notes: 'Available in strip packs.' },
      { med: MEDS.cetirizine, status: 'available', quantity: 110, price: 3.0, hoursAgo: 2, notes: 'Available over the counter.' },
      { med: MEDS.orsaline, status: 'available', quantity: 85, price: 6.0, hoursAgo: 4, notes: 'Full box stock available.' },
      { med: MEDS.ibuprofen, status: 'available', quantity: 65, price: 2.5, hoursAgo: 3, notes: 'Available.' },
    ],
  },
  {
    userId: 'owner_pharma_3',
    pharmacyId: 'pharma-3',
    applicationId: 'app_pharma_3',
    name: 'CityWell Pharmacy',
    ownerName: 'Nusrat Jahan',
    phone: '+8801711000003',
    email: 'citywell@medifind.bd',
    password: 'CityWell#2026',
    streetAddress: 'Plot 12, Green Road Junction',
    area: 'Panthapath',
    city: 'Dhaka',
    postalCode: '1205',
    latitude: 23.7524,
    longitude: 90.3886,
    licenseNo: 'DGDA-DH-39821',
    issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
    licenseExpiryDate: '2028-09-30',
    licenseType: 'Retail Drug Licence (Form 24)',
    structuredHours: EXTENDED_WEEKLY_HOURS,
    hoursLabel: 'Mon-Sun: 08:00 - 23:00',
    status: 'verified',
    verificationReason: 'Verified Panthapath hospital-corridor pharmacy.',
    decisionReason: 'Verified Panthapath hospital-corridor pharmacy.',
    nextStep: 'Pharmacy listing is verified and eligible for public medicine availability reporting.',
    notes: 'Located opposite Panthapath medical complex.',
    submittedHoursAgo: 190,
    medicines: [
      { med: MEDS.paracetamol, status: 'available', quantity: 80, price: 1.5, hoursAgo: 26, notes: 'Updated yesterday — confirmation due.' },
      { med: MEDS.panadol, status: 'available', quantity: 64, price: 4.5, hoursAgo: 3, notes: 'Imported strip packs available.' },
      { med: MEDS.fexo120, status: 'low', quantity: 9, price: 9.0, hoursAgo: 4, notes: 'Only 9 tablets remaining.' },
      { med: MEDS.ceevit250, status: 'available', quantity: 200, price: 2.0, hoursAgo: 2, notes: 'Vitamin C chewable strips available.' },
      { med: MEDS.ciprocin500, status: 'available', quantity: 45, price: 15.0, hoursAgo: 5, notes: 'Prescription required.' },
      { med: MEDS.sergel20, status: 'available', quantity: 110, price: 7.5, hoursAgo: 2, notes: 'Available.' },
    ],
  },
  {
    userId: 'owner_pharma_4',
    pharmacyId: 'pharma-4',
    applicationId: 'app_pharma_4',
    name: 'Lazz Pharma Gulshan',
    ownerName: 'Farhana Yasmin',
    phone: '+8801711000004',
    email: 'lazz.gulshan@medifind.bd',
    password: 'LazzGulshan#2026',
    streetAddress: 'Plot 44, Gulshan Avenue',
    area: 'Gulshan',
    city: 'Dhaka',
    postalCode: '1212',
    latitude: 23.7949,
    longitude: 90.4143,
    licenseNo: 'DGDA-DH-60114',
    issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
    licenseExpiryDate: '2029-03-31',
    licenseType: 'Model Pharmacy Licence',
    structuredHours: ROUND_THE_CLOCK_HOURS,
    hoursLabel: 'Mon-Sun: 24 Hours',
    status: 'verified',
    verificationReason: '24/7 Model Pharmacy licence verified for Gulshan-2.',
    decisionReason: '24/7 Model Pharmacy licence verified for Gulshan-2.',
    nextStep: 'Pharmacy listing is verified and eligible for public medicine availability reporting.',
    notes: '24/7 flagship dispensary with temperature-controlled inventory.',
    submittedHoursAgo: 180,
    medicines: [
      { med: MEDS.napaExtra, status: 'available', quantity: 320, price: 3.5, hoursAgo: 1, notes: '24/7 counter stock verified.' },
      { med: MEDS.napa500, status: 'available', quantity: 500, price: 1.2, hoursAgo: 1, notes: '24/7 high-volume stock.' },
      { med: MEDS.ace500, status: 'available', quantity: 180, price: 1.2, hoursAgo: 2, notes: 'Fresh Square batch.' },
      { med: MEDS.amoxicillin, status: 'available', quantity: 75, price: 10.0, hoursAgo: 3, notes: 'Prescription required at counter.' },
      { med: MEDS.azithrocin, status: 'available', quantity: 60, price: 35.0, hoursAgo: 2, notes: 'Available with valid prescription.' },
      { med: MEDS.sergel20, status: 'available', quantity: 140, price: 7.5, hoursAgo: 1, notes: 'Fresh batch available.' },
      { med: MEDS.monas10, status: 'available', quantity: 55, price: 17.5, hoursAgo: 4, notes: 'Prescription medication in stock.' },
      { med: MEDS.amdocal5, status: 'available', quantity: 100, price: 5.0, hoursAgo: 2, notes: 'Regular cardiac refill stock.' },
    ],
  },
  {
    userId: 'owner_pharma_5',
    pharmacyId: 'pharma-5',
    applicationId: 'app_pharma_5',
    name: 'Arogga Care Banani',
    ownerName: 'Sadia Afrin',
    phone: '+8801711000005',
    email: 'arogga.banani@medifind.bd',
    password: 'AroggaBanani#2026',
    streetAddress: 'House 72, Road 11, Block F',
    area: 'Banani',
    city: 'Dhaka',
    postalCode: '1213',
    latitude: 23.7937,
    longitude: 90.4066,
    licenseNo: 'DGDA-DH-60115',
    issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
    licenseExpiryDate: '2028-10-31',
    licenseType: 'Retail Drug Licence (Form 24)',
    structuredHours: STANDARD_WEEKLY_HOURS,
    hoursLabel: 'Mon-Sun: 08:30 - 22:30',
    status: 'verified',
    verificationReason: 'Verified retail pharmacy in Banani Block F.',
    decisionReason: 'Verified retail pharmacy in Banani Block F.',
    nextStep: 'Pharmacy listing is verified and eligible for public medicine availability reporting.',
    notes: 'Neighborhood pharmacy on Banani Road 11.',
    submittedHoursAgo: 165,
    medicines: [
      { med: MEDS.napa500, status: 'available', quantity: 190, price: 1.2, hoursAgo: 2, notes: 'Fresh stock verified.' },
      { med: MEDS.cetirizine, status: 'available', quantity: 130, price: 3.0, hoursAgo: 1, notes: 'Available at front desk.' },
      { med: MEDS.sergel20, status: 'low', quantity: 6, price: 7.5, hoursAgo: 3, notes: 'Low stock — few strips left.' },
      { med: MEDS.ibuprofen, status: 'available', quantity: 85, price: 2.5, hoursAgo: 2, notes: 'NSAID tablets available.' },
      { med: MEDS.entacyd, status: 'available', quantity: 110, price: 2.0, hoursAgo: 4, notes: 'Chewable antacid strips.' },
      { med: MEDS.vitaminD, status: 'available', quantity: 70, price: 18.0, hoursAgo: 2, notes: 'Cholecalciferol capsules available.' },
    ],
  },
  {
    userId: 'owner_pharma_6',
    pharmacyId: 'pharma-6',
    applicationId: 'app_pharma_6',
    name: 'MedExpress 24/7 Bashundhara',
    ownerName: 'Tanvir Ahmed',
    phone: '+8801711000006',
    email: 'medexpress@medifind.bd',
    password: 'MedExpress#2026',
    streetAddress: 'Block A, Bashundhara R/A Main Gate',
    area: 'Bashundhara',
    city: 'Dhaka',
    postalCode: '1229',
    latitude: 23.8135,
    longitude: 90.4241,
    licenseNo: 'DGDA-DH-60116',
    issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
    licenseExpiryDate: '2029-05-31',
    licenseType: 'Model Pharmacy Licence',
    structuredHours: ROUND_THE_CLOCK_HOURS,
    hoursLabel: 'Mon-Sun: 24 Hours',
    status: 'verified',
    verificationReason: 'Verified 24/7 pharmacy at Bashundhara R/A Main Gate.',
    decisionReason: 'Verified 24/7 pharmacy at Bashundhara R/A Main Gate.',
    nextStep: 'Pharmacy listing is verified and eligible for public medicine availability reporting.',
    notes: 'Open 24/7 near Bashundhara residential entrance.',
    submittedHoursAgo: 150,
    medicines: [
      { med: MEDS.napaExtra, status: 'available', quantity: 210, price: 3.5, hoursAgo: 1, notes: '24/7 Bashundhara Gate counter.' },
      { med: MEDS.amoxicillin, status: 'low', quantity: 10, price: 10.0, hoursAgo: 2, notes: 'Low stock — prescription required.' },
      { med: MEDS.losectil20, status: 'available', quantity: 145, price: 6.5, hoursAgo: 2, notes: 'Available.' },
      { med: MEDS.orsaline, status: 'available', quantity: 300, price: 6.0, hoursAgo: 1, notes: 'Bulk ORSaline sachets ready.' },
      { med: MEDS.azithrocin, status: 'out', quantity: 0, price: 35.0, hoursAgo: 5, notes: 'Out of stock until evening delivery.' },
      { med: MEDS.paracetamol, status: 'available', quantity: 180, price: 1.5, hoursAgo: 1, notes: 'Fresh batch.' },
    ],
  },
  {
    userId: 'owner_pharma_7',
    pharmacyId: 'pharma-7',
    applicationId: 'app_pharma_7',
    name: 'Popular Pharma Uttara',
    ownerName: 'Shafiqul Alam',
    phone: '+8801711000007',
    email: 'popular.uttara@medifind.bd',
    password: 'PopularUttara#2026',
    streetAddress: 'House 19, Sonargaon Janapath, Sector 7',
    area: 'Uttara',
    city: 'Dhaka',
    postalCode: '1230',
    latitude: 23.8686,
    longitude: 90.3992,
    licenseNo: 'DGDA-DH-60117',
    issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
    licenseExpiryDate: '2028-08-31',
    licenseType: 'Retail Drug Licence (Form 24)',
    structuredHours: STANDARD_WEEKLY_HOURS,
    hoursLabel: 'Mon-Sun: 08:30 - 22:30',
    status: 'verified',
    verificationReason: 'Verified retail pharmacy in Uttara Sector 7.',
    decisionReason: 'Verified retail pharmacy in Uttara Sector 7.',
    nextStep: 'Pharmacy listing is verified and eligible for public medicine availability reporting.',
    notes: 'Serving Uttara Sectors 1–11 with regular chronic care refills.',
    submittedHoursAgo: 140,
    medicines: [
      { med: MEDS.napa500, status: 'available', quantity: 175, price: 1.2, hoursAgo: 3, notes: 'Uttara Sector 7 stock.' },
      { med: MEDS.ace500, status: 'available', quantity: 125, price: 1.2, hoursAgo: 2, notes: 'Available.' },
      { med: MEDS.fexo120, status: 'available', quantity: 80, price: 9.0, hoursAgo: 4, notes: 'Allergy relief tablets in stock.' },
      { med: MEDS.ceevit250, status: 'available', quantity: 160, price: 2.0, hoursAgo: 3, notes: 'Available.' },
      { med: MEDS.amdocal5, status: 'available', quantity: 90, price: 5.0, hoursAgo: 2, notes: 'Prescription required.' },
      { med: MEDS.comet500, status: 'available', quantity: 140, price: 5.0, hoursAgo: 2, notes: 'Diabetes maintenance stock.' },
    ],
  },
  {
    userId: 'owner_pharma_8',
    pharmacyId: 'pharma-8',
    applicationId: 'app_pharma_8',
    name: 'Ibn Sina Model Pharmacy',
    ownerName: 'Dr. Mizanur Chowdhury',
    phone: '+8801711000008',
    email: 'ibnsina.mhp@medifind.bd',
    password: 'IbnSina#2026',
    streetAddress: '15/A Asad Avenue',
    area: 'Mohammadpur',
    city: 'Dhaka',
    postalCode: '1207',
    latitude: 23.7604,
    longitude: 90.3672,
    licenseNo: 'DGDA-DH-60118',
    issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
    licenseExpiryDate: '2029-06-30',
    licenseType: 'Model Pharmacy Licence',
    structuredHours: EXTENDED_WEEKLY_HOURS,
    hoursLabel: 'Mon-Sun: 08:00 - 23:00',
    status: 'verified',
    verificationReason: 'Verified Model Pharmacy in Mohammadpur.',
    decisionReason: 'Verified Model Pharmacy in Mohammadpur.',
    nextStep: 'Pharmacy listing is verified and eligible for public medicine availability reporting.',
    notes: 'Licensed model pharmacy near Town Hall, Mohammadpur.',
    submittedHoursAgo: 130,
    medicines: [
      { med: MEDS.napaExtra, status: 'available', quantity: 195, price: 3.5, hoursAgo: 2, notes: 'Verified model pharmacy stock.' },
      { med: MEDS.seclo, status: 'available', quantity: 110, price: 7.0, hoursAgo: 1, notes: 'Fresh batch.' },
      { med: MEDS.monas10, status: 'available', quantity: 65, price: 17.5, hoursAgo: 3, notes: 'Prescription required.' },
      { med: MEDS.comet500, status: 'available', quantity: 130, price: 5.0, hoursAgo: 2, notes: 'Available with prescription.' },
      { med: MEDS.ciprocin500, status: 'low', quantity: 8, price: 15.0, hoursAgo: 4, notes: 'Low stock — prescription required.' },
      { med: MEDS.paracetamol, status: 'available', quantity: 210, price: 1.5, hoursAgo: 1, notes: 'Available.' },
    ],
  },
  {
    userId: 'owner_pharma_9',
    pharmacyId: 'pharma-9',
    applicationId: 'app_pharma_9',
    name: 'Dhaka Central Chemists',
    ownerName: 'Ashraful Karim',
    phone: '+8801711000009',
    email: 'dhakacentral@medifind.bd',
    password: 'DhakaCentral#2026',
    streetAddress: '48 Dilkusha C/A',
    area: 'Motijheel',
    city: 'Dhaka',
    postalCode: '1000',
    latitude: 23.7279,
    longitude: 90.4202,
    licenseNo: 'DGDA-DH-60119',
    issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
    licenseExpiryDate: '2028-07-31',
    licenseType: 'Retail Drug Licence (Form 24)',
    structuredHours: STANDARD_WEEKLY_HOURS,
    hoursLabel: 'Mon-Sun: 08:30 - 22:30',
    status: 'verified',
    verificationReason: 'Verified commercial-district pharmacy in Motijheel.',
    decisionReason: 'Verified commercial-district pharmacy in Motijheel.',
    nextStep: 'Pharmacy listing is verified and eligible for public medicine availability reporting.',
    notes: 'Serving Motijheel and Dilkusha commercial zone.',
    submittedHoursAgo: 120,
    medicines: [
      { med: MEDS.napa500, status: 'available', quantity: 220, price: 1.2, hoursAgo: 2, notes: 'Motijheel branch stock.' },
      { med: MEDS.entacyd, status: 'available', quantity: 140, price: 2.0, hoursAgo: 3, notes: 'Available.' },
      { med: MEDS.atova10, status: 'available', quantity: 55, price: 12.0, hoursAgo: 4, notes: 'Prescription required.' },
      { med: MEDS.vitaminD, status: 'available', quantity: 60, price: 18.0, hoursAgo: 3, notes: 'Vitamin D3 available.' },
      { med: MEDS.ibuprofen, status: 'available', quantity: 95, price: 2.5, hoursAgo: 2, notes: 'Available.' },
      { med: MEDS.panadol, status: 'available', quantity: 80, price: 4.5, hoursAgo: 2, notes: 'Available.' },
    ],
  },
  {
    userId: 'owner_pharma_10',
    pharmacyId: 'pharma-10',
    applicationId: 'app_pharma_10',
    name: 'Baridhara LifeCare Apothecary',
    ownerName: 'Nafisa Tabassum',
    phone: '+8801711000010',
    email: 'lifecare.baridhara@medifind.bd',
    password: 'LifeCare#2026',
    streetAddress: 'Plot 9, Progoti Sarani, Block J',
    area: 'Baridhara',
    city: 'Dhaka',
    postalCode: '1212',
    latitude: 23.8025,
    longitude: 90.4230,
    licenseNo: 'DGDA-DH-60120',
    issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
    licenseExpiryDate: '2029-04-30',
    licenseType: 'Model Pharmacy Licence',
    structuredHours: ROUND_THE_CLOCK_HOURS,
    hoursLabel: 'Mon-Sun: 24 Hours',
    status: 'verified',
    verificationReason: 'Verified 24/7 apothecary in Baridhara Block J.',
    decisionReason: 'Verified 24/7 apothecary in Baridhara Block J.',
    nextStep: 'Pharmacy listing is verified and eligible for public medicine availability reporting.',
    notes: '24/7 pharmacy with chronic care and pediatric formulations.',
    submittedHoursAgo: 110,
    medicines: [
      { med: MEDS.paracetamol, status: 'available', quantity: 170, price: 1.5, hoursAgo: 1, notes: 'Available 24/7.' },
      { med: MEDS.amoxicillin, status: 'available', quantity: 50, price: 10.0, hoursAgo: 2, notes: 'Prescription required.' },
      { med: MEDS.cetirizine, status: 'available', quantity: 95, price: 3.0, hoursAgo: 2, notes: 'Available.' },
      { med: MEDS.atova10, status: 'low', quantity: 7, price: 12.0, hoursAgo: 3, notes: 'Low stock — few strips left.' },
      { med: MEDS.losectil20, status: 'available', quantity: 105, price: 6.5, hoursAgo: 2, notes: 'Available.' },
      { med: MEDS.orsaline, status: 'available', quantity: 150, price: 6.0, hoursAgo: 1, notes: 'Fresh batch.' },
    ],
  },

  // 5 Non-Verified Pharmacies: 2 Pending, 2 Suspended, 1 Rejected
  {
    userId: 'owner_pharma_11',
    pharmacyId: 'pharma-unverified-4',
    applicationId: 'app_pharma_11',
    name: 'Metro Care Chemists',
    ownerName: 'Kamrul Hasan',
    phone: '+8801711999911',
    email: 'metrocare@medifind.bd',
    password: 'MetroCare#2026',
    streetAddress: '32 Kazi Nazrul Islam Ave',
    area: 'Farmgate',
    city: 'Dhaka',
    postalCode: '1215',
    latitude: 23.7561,
    longitude: 90.3872,
    licenseNo: 'DGDA-PEND-1011',
    issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
    licenseExpiryDate: '2028-12-31',
    licenseType: 'Retail Drug Licence (Form 24)',
    structuredHours: STANDARD_WEEKLY_HOURS,
    hoursLabel: 'Mon-Sun: 08:30 - 22:30',
    status: 'pending',
    notes: 'Pending initial administrator verification for Farmgate branch.',
    submittedHoursAgo: 18,
    medicines: [
      { med: MEDS.paracetamol, status: 'available', quantity: 90, price: 1.5, hoursAgo: 12, notes: 'Initial inventory prepared pending verification.' },
      { med: MEDS.seclo, status: 'available', quantity: 40, price: 7.0, hoursAgo: 12, notes: 'Pending verification.' },
      { med: MEDS.cetirizine, status: 'low', quantity: 8, price: 3.0, hoursAgo: 14, notes: 'Pending verification.' },
      { med: MEDS.orsaline, status: 'available', quantity: 50, price: 6.0, hoursAgo: 12, notes: 'Pending verification.' },
    ],
  },
  {
    userId: 'owner_pharma_12',
    pharmacyId: 'pharma-12',
    applicationId: 'app_pharma_12',
    name: 'Mirpur Wellness Dispensary',
    ownerName: 'Taslima Akter',
    phone: '+8801711999912',
    email: 'mirpur.wellness@medifind.bd',
    password: 'MirpurWell#2026',
    streetAddress: 'Plot 14, Begum Rokeya Sarani, Mirpur-10',
    area: 'Mirpur',
    city: 'Dhaka',
    postalCode: '1216',
    latitude: 23.8069,
    longitude: 90.3687,
    licenseNo: 'DGDA-PEND-1012',
    issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
    licenseExpiryDate: '2028-10-15',
    licenseType: 'Retail Drug Licence (Form 24)',
    structuredHours: STANDARD_WEEKLY_HOURS,
    hoursLabel: 'Mon-Sun: 08:30 - 22:30',
    status: 'pending',
    notes: 'Application submitted from Mirpur-10 Circle; awaiting licence review.',
    submittedHoursAgo: 8,
    medicines: [
      { med: MEDS.napa500, status: 'available', quantity: 100, price: 1.2, hoursAgo: 8, notes: 'Pre-launch stock listed pending review.' },
      { med: MEDS.napaExtra, status: 'available', quantity: 70, price: 3.5, hoursAgo: 8, notes: 'Pending verification.' },
      { med: MEDS.sergel20, status: 'available', quantity: 45, price: 7.5, hoursAgo: 8, notes: 'Pending verification.' },
      { med: MEDS.ceevit250, status: 'available', quantity: 80, price: 2.0, hoursAgo: 8, notes: 'Pending verification.' },
    ],
  },
  {
    userId: 'owner_pharma_13',
    pharmacyId: 'pharma-13',
    applicationId: 'app_pharma_13',
    name: 'Badda Sunrise Pharmacy',
    ownerName: 'Rafiqul Islam',
    phone: '+8801711999913',
    email: 'badda.sunrise@medifind.bd',
    password: 'BaddaSun#2026',
    streetAddress: 'House 88, Bir Uttam Rafiqul Islam Ave, Middle Badda',
    area: 'Badda',
    city: 'Dhaka',
    postalCode: '1212',
    latitude: 23.7806,
    longitude: 90.4266,
    licenseNo: 'DGDA-SUSP-1013',
    issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
    licenseExpiryDate: '2028-05-20',
    licenseType: 'Retail Drug Licence (Form 24)',
    structuredHours: STANDARD_WEEKLY_HOURS,
    hoursLabel: 'Mon-Sun: 08:30 - 22:30',
    status: 'suspended',
    verificationReason: 'Suspended pending DGDA cold-chain storage temperature log compliance inspection.',
    decisionReason: 'Suspended pending DGDA cold-chain storage temperature log compliance inspection.',
    nextStep: 'Contact MediFind Compliance with your Drug License number and cold-chain log to request reinstatement.',
    notes: 'Account temporarily suspended during compliance review.',
    submittedHoursAgo: 96,
    medicines: [
      { med: MEDS.paracetamol, status: 'available', quantity: 60, price: 1.5, hoursAgo: 36, notes: 'Stock frozen during suspension.' },
      { med: MEDS.amoxicillin, status: 'low', quantity: 5, price: 10.0, hoursAgo: 36, notes: 'Stock frozen during suspension.' },
      { med: MEDS.vitaminD, status: 'available', quantity: 25, price: 18.0, hoursAgo: 36, notes: 'Stock frozen during suspension.' },
      { med: MEDS.entacyd, status: 'available', quantity: 40, price: 2.0, hoursAgo: 36, notes: 'Stock frozen during suspension.' },
    ],
  },
  {
    userId: 'owner_pharma_14',
    pharmacyId: 'pharma-14',
    applicationId: 'app_pharma_14',
    name: 'Rampura Medico Hall',
    ownerName: 'Jahangir Alam',
    phone: '+8801711999914',
    email: 'rampura.medico@medifind.bd',
    password: 'RampuraMed#2026',
    streetAddress: '214 DIT Road, East Rampura',
    area: 'Rampura',
    city: 'Dhaka',
    postalCode: '1219',
    latitude: 23.7618,
    longitude: 90.4215,
    licenseNo: 'DGDA-SUSP-1014',
    issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
    licenseExpiryDate: '2028-03-10',
    licenseType: 'Retail Drug Licence (Form 24)',
    structuredHours: EXTENDED_WEEKLY_HOURS,
    hoursLabel: 'Mon-Sun: 08:00 - 23:00',
    status: 'suspended',
    verificationReason: 'Temporarily suspended due to repeated stock discrepancy reports awaiting counter audit.',
    decisionReason: 'Temporarily suspended due to repeated stock discrepancy reports awaiting counter audit.',
    nextStep: 'Submit updated physical stock audit confirmation to MediFind Compliance for reactivation.',
    notes: 'Suspended pending stock audit verification.',
    submittedHoursAgo: 120,
    medicines: [
      { med: MEDS.napa500, status: 'out', quantity: 0, price: 1.2, hoursAgo: 40, notes: 'Suspended pending audit.' },
      { med: MEDS.seclo, status: 'low', quantity: 6, price: 7.0, hoursAgo: 40, notes: 'Suspended pending audit.' },
      { med: MEDS.ibuprofen, status: 'available', quantity: 40, price: 2.5, hoursAgo: 40, notes: 'Suspended pending audit.' },
      { med: MEDS.comet500, status: 'available', quantity: 55, price: 5.0, hoursAgo: 40, notes: 'Suspended pending audit.' },
    ],
  },
  {
    userId: 'owner_pharma_15',
    pharmacyId: 'pharma-15',
    applicationId: 'app_pharma_15',
    name: 'Wari Heritage Pharmacy',
    ownerName: 'Syed Mahbubur Rahman',
    phone: '+8801711999915',
    email: 'wari.heritage@medifind.bd',
    password: 'WariHeritage#2026',
    streetAddress: '64 Rankin Street',
    area: 'Wari',
    city: 'Dhaka',
    postalCode: '1203',
    latitude: 23.7191,
    longitude: 90.4178,
    licenseNo: 'DGDA-REJ-1015',
    issuingAuthority: 'Directorate General of Drug Administration (DGDA)',
    licenseExpiryDate: '2027-09-30',
    licenseType: 'Retail Drug Licence (Form 24)',
    structuredHours: STANDARD_WEEKLY_HOURS,
    hoursLabel: 'Mon-Sun: 08:30 - 22:30',
    status: 'rejected',
    verificationReason: 'Submitted drug trade licence document scan was illegible; please upload a clear renewal copy and resubmit.',
    decisionReason: 'Submitted drug trade licence document scan was illegible; please upload a clear renewal copy and resubmit.',
    nextStep: 'Update the flagged licence details and resubmit your onboarding application.',
    notes: 'Requires clearer licence scan before verification approval.',
    submittedHoursAgo: 48,
    medicines: [
      { med: MEDS.paracetamol, status: 'available', quantity: 75, price: 1.5, hoursAgo: 20, notes: 'Draft inventory saved prior to resubmission.' },
      { med: MEDS.panadol, status: 'available', quantity: 30, price: 4.5, hoursAgo: 20, notes: 'Draft inventory.' },
      { med: MEDS.fexo120, status: 'available', quantity: 45, price: 9.0, hoursAgo: 20, notes: 'Draft inventory.' },
      { med: MEDS.orsaline, status: 'available', quantity: 90, price: 6.0, hoursAgo: 20, notes: 'Draft inventory.' },
    ],
  },
];

export const SEEDED_CUSTOMER_USER: { user: User; password: string } = {
  user: {
    id: 'customer_demo_1',
    name: 'Tariqul Islam (Customer)',
    email: 'customer@medifind.bd',
    phone: '+8801700000100',
    role: 'CUSTOMER',
    status: 'active',
  },
  password: 'Customer#2026',
};

export const SEEDED_PHARMACY_CREDENTIALS: SeededPharmacyCredential[] = PHARMACY_SEEDS.map((seed) => {
  const formattedAddress = `${seed.streetAddress}, ${seed.area}, ${seed.city} - ${seed.postalCode}`;
  const submittedAt = new Date(Date.now() - seed.submittedHoursAgo * 60 * 60 * 1000).toISOString();

  const user: User = {
    id: seed.userId,
    name: seed.ownerName,
    email: seed.email,
    phone: seed.phone,
    role: 'PHARMACY',
    status: 'active',
    pharmacyId: seed.pharmacyId,
  };

  const payload: PharmacyApplicationPayload = {
    name: seed.name,
    ownerName: seed.ownerName,
    phone: seed.phone,
    email: seed.email,
    streetAddress: seed.streetAddress,
    city: seed.city,
    area: seed.area,
    postalCode: seed.postalCode,
    formattedAddress,
    licenseNo: seed.licenseNo,
    issuingAuthority: seed.issuingAuthority,
    licenseExpiryDate: seed.licenseExpiryDate,
    licenseType: seed.licenseType,
    latitude: seed.latitude,
    longitude: seed.longitude,
    location: {
      type: 'Point',
      coordinates: [seed.longitude, seed.latitude],
    },
    openingHours: formatHoursSummary(seed.structuredHours, seed.hoursLabel),
    structuredHours: seed.structuredHours,
    notes: seed.notes,
  };

  const messageByStatus: Record<VerificationStatus, string> = {
    verified: 'Your pharmacy is verified and publicly listed on MediFind.',
    pending: 'Pharmacy application submitted successfully and is pending administrator review.',
    suspended: 'Your pharmacy listing is currently suspended pending compliance review.',
    rejected: 'Pharmacy application requires revision before approval can be granted.',
  };

  const application: PharmacyApplicationResponse = {
    applicationId: seed.applicationId,
    pharmacyId: seed.pharmacyId,
    status: seed.status,
    submittedAt,
    message: messageByStatus[seed.status],
    data: payload,
    verificationReason: seed.verificationReason,
    decisionReason: seed.decisionReason,
    nextStep: seed.nextStep,
  };

  const stocks: StockInventoryRecord[] = seed.medicines.map((m) =>
    makeStock(
      seed.pharmacyId,
      seed.userId,
      seed.ownerName,
      m.med,
      m.status,
      m.quantity,
      m.price,
      m.hoursAgo,
      m.notes
    )
  );

  return {
    user,
    password: seed.password,
    application,
    stocks,
  };
});

let didSeedInMemoryRun = false;

/**
 * Idempotently populates localStorage in development Mock Adapter mode so that
 * all 15 pharmacies, their owner login accounts, verification statuses, and
 * medicine inventories are immediately available across Customer, Owner, and Admin pages.
 */
export function ensureMockDataSeeded(): void {
  if (typeof localStorage === 'undefined') return;
  if (import.meta.env?.PROD || import.meta.env?.VITE_USE_MOCK_API === 'false') {
    return;
  }

  try {
    const existingVersion = localStorage.getItem(MOCK_SEED_VERSION_KEY);
    if (didSeedInMemoryRun && existingVersion === MOCK_SEED_VERSION) {
      return;
    }

    // 1. Seed owner & customer user accounts without overwriting user-registered accounts
    let existingUsers: Array<User & { password?: string }> = [];
    try {
      const rawUsers = localStorage.getItem(MOCK_USERS_KEY);
      if (rawUsers) {
        const parsed = JSON.parse(rawUsers);
        if (Array.isArray(parsed)) existingUsers = parsed;
      }
    } catch {
      existingUsers = [];
    }

    const userByEmail = new Map<string, User & { password?: string }>();
    for (const u of existingUsers) {
      if (u && typeof u.email === 'string') {
        userByEmail.set(u.email.trim().toLowerCase(), u);
      }
    }

    for (const cred of SEEDED_PHARMACY_CREDENTIALS) {
      const emailKey = cred.user.email.toLowerCase();
      if (!userByEmail.has(emailKey)) {
        userByEmail.set(emailKey, { ...cred.user, password: cred.password });
      }
    }
    if (!userByEmail.has(SEEDED_CUSTOMER_USER.user.email.toLowerCase())) {
      userByEmail.set(SEEDED_CUSTOMER_USER.user.email.toLowerCase(), {
        ...SEEDED_CUSTOMER_USER.user,
        password: SEEDED_CUSTOMER_USER.password,
      });
    }

    localStorage.setItem(MOCK_USERS_KEY, JSON.stringify(Array.from(userByEmail.values())));

    // 2. Seed each pharmacy application (owner-scoped key) and stock inventory if absent
    for (const cred of SEEDED_PHARMACY_CREDENTIALS) {
      const appKey = `${MOCK_APP_PREFIX}_${cred.user.id}`;
      if (!localStorage.getItem(appKey)) {
        localStorage.setItem(appKey, JSON.stringify(cred.application));
      }

      const stockKey = `${MOCK_STOCK_PREFIX}_${cred.application.pharmacyId}`;
      if (!localStorage.getItem(stockKey)) {
        localStorage.setItem(stockKey, JSON.stringify(cred.stocks));

        // Seed initial history entry for the first medicine so stock history modal has data
        const firstStock = cred.stocks[0];
        if (firstStock && cred.application.pharmacyId) {
          const histKey = `${MOCK_HISTORY_PREFIX}_${cred.application.pharmacyId}_${firstStock.stockId}`;
          if (!localStorage.getItem(histKey)) {
            const histEntry: StockHistoryRecord = {
              historyId: `hist_seed_${cred.application.pharmacyId}`,
              stockId: firstStock.stockId,
              pharmacyId: cred.application.pharmacyId,
              medicineId: firstStock.medicineId,
              oldStatus: null,
              newStatus: firstStock.status,
              oldQuantity: null,
              newQuantity: firstStock.quantity ?? null,
              changedBy: cred.user.id,
              changedByName: cred.user.name,
              changedAt: firstStock.updatedAt,
            };
            localStorage.setItem(histKey, JSON.stringify([histEntry]));
          }
        }
      }
    }

    localStorage.setItem(MOCK_SEED_VERSION_KEY, MOCK_SEED_VERSION);
    didSeedInMemoryRun = true;
  } catch {
    // Ignore storage quota or restricted context errors
  }
}
