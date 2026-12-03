// frontend/src/features/customer/services/medicineCatalogueService.ts
import { api } from '../../../services/api';
import { isMockApiEnabled } from '../../../services/pharmacyService';
import type { MedicineSuggestion } from '../types';

export interface MedicineCatalogueItem extends MedicineSuggestion {
  manufacturer?: string;
  isCatalogueVerified: boolean;
  sameGenericAlternatives?: string[];
  description?: string;
}

// Seeded catalogue items adhering to DGDA essential drugs / MediFind catalogue
const CATALOGUE_SEED: MedicineCatalogueItem[] = [
  {
    id: 'med-paracetamol-500',
    name: 'Paracetamol 500 mg tablet',
    genericName: 'Paracetamol',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'Square Pharmaceuticals',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Generic Paracetamol', 'Panadol 500 mg', 'Napa 500 mg', 'Ace 500 mg'],
    description: 'Oral analgesic and antipyretic agent.',
  },
  {
    id: 'med-panadol-500',
    name: 'Panadol 500 mg tablet',
    genericName: 'Paracetamol',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'GSK Consumer Healthcare',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Paracetamol 500 mg', 'Napa 500 mg', 'Ace 500 mg'],
    description: 'Brand formulated paracetamol for pain and fever relief.',
  },
  {
    id: 'med-amoxicillin-500',
    name: 'Amoxicillin 500 mg capsule',
    genericName: 'Amoxicillin',
    strength: '500 mg',
    form: 'Capsule',
    manufacturer: 'Beximco Pharma',
    isCatalogueVerified: true,
    prescriptionRequired: true,
    sameGenericAlternatives: ['Moxacil 500 mg', 'Tyclav 500 mg'],
    description: 'Broad-spectrum beta-lactam antibacterial.',
  },
  {
    id: 'med-cetirizine-10',
    name: 'Cetirizine 10 mg tablet',
    genericName: 'Cetirizine Hydrochloride',
    strength: '10 mg',
    form: 'Tablet',
    manufacturer: 'Incepta Pharmaceuticals',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Alatrol 10 mg', 'Cetriz 10 mg'],
    description: 'Second-generation non-sedating antihistamine.',
  },
  {
    id: 'med-ibuprofen-200',
    name: 'Ibuprofen 200 mg tablet',
    genericName: 'Ibuprofen',
    strength: '200 mg',
    form: 'Tablet',
    manufacturer: 'Renata Limited',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Flamyd 200 mg', 'Profen 200 mg'],
    description: 'Nonsteroidal anti-inflammatory drug (NSAID).',
  },
  {
    id: 'med-vitamin-d-1000',
    name: 'Vitamin D3 1000 IU capsule',
    genericName: 'Cholecalciferol',
    strength: '1000 IU',
    form: 'Capsule',
    manufacturer: 'Healthcare Pharmaceuticals',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['D-Rise 1000 IU', 'Ostocal D'],
    description: 'Dietary vitamin D3 supplement.',
  },
];

export const medicineCatalogueService = {
  /**
   * Search medicine catalogue by brand name, generic name, or strength.
   * Calls GET /api/medicines?q=... in live mode; uses CATALOGUE_SEED only when mock API is enabled.
   */
  async searchSuggestions(searchTerm: string): Promise<MedicineCatalogueItem[]> {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return [];

    if (!isMockApiEnabled()) {
      try {
        const response = await api.get('/medicines', { params: { q: searchTerm.trim(), limit: 15 } });
        const rawList = response.data?.data ?? response.data;
        if (!Array.isArray(rawList)) return [];
        return rawList.map((item: Record<string, unknown>) => ({
          id: String(item.id || item._id || ''),
          name: String(item.name || item.brandName || ''),
          genericName: String(item.genericName || ''),
          strength: String(item.strength || ''),
          form: String(item.form || item.dosageForm || ''),
          manufacturer: typeof item.manufacturer === 'string' ? item.manufacturer : undefined,
          isCatalogueVerified: item.active !== false,
          prescriptionRequired: Boolean(item.prescriptionRequired),
          description: typeof item.description === 'string' ? item.description : undefined,
        }));
      } catch {
        return [];
      }
    }

    const queryWords = query.split(/\s+/).filter(Boolean);
    return CATALOGUE_SEED.filter((item) => {
      const target = `${item.name} ${item.genericName} ${item.strength}`.toLowerCase();
      return queryWords.every((word) => target.includes(word));
    });
  },
};

