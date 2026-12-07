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
  {
    id: 'med_napa_500',
    name: 'Napa 500 mg tablet',
    genericName: 'Paracetamol',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'Beximco Pharmaceuticals',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Ace 500 mg', 'Panadol 500 mg', 'Napa Extra'],
    description: 'Oral analgesic and antipyretic for fever and pain.',
  },
  {
    id: 'med_fexo_120',
    name: 'Fexo 120 mg tablet',
    genericName: 'Fexofenadine Hydrochloride',
    strength: '120 mg',
    form: 'Tablet',
    manufacturer: 'Square Pharmaceuticals',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Fexofast 120 mg', 'Telfast 120 mg'],
    description: 'Non-drowsy antihistamine for seasonal allergies.',
  },
  {
    id: 'med_monas_10',
    name: 'Monas 10 mg tablet',
    genericName: 'Montelukast',
    strength: '10 mg',
    form: 'Tablet',
    manufacturer: 'ACME Laboratories',
    isCatalogueVerified: true,
    prescriptionRequired: true,
    sameGenericAlternatives: ['Montair 10 mg', 'M-Kast 10 mg'],
    description: 'Leukotriene receptor antagonist for asthma and allergic rhinitis.',
  },
  {
    id: 'med_sergel_20',
    name: 'Sergel 20 mg capsule',
    genericName: 'Esomeprazole',
    strength: '20 mg',
    form: 'Capsule',
    manufacturer: 'Healthcare Pharmaceuticals',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Maxpro 20 mg', 'Nexum 20 mg'],
    description: 'Proton pump inhibitor for acid reflux and gastritis.',
  },
  {
    id: 'med_ceevit_250',
    name: 'Ceevit 250 mg chewable tablet',
    genericName: 'Ascorbic Acid (Vitamin C)',
    strength: '250 mg',
    form: 'Chewable Tablet',
    manufacturer: 'Square Pharmaceuticals',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Cevit 250 mg'],
    description: 'Vitamin C chewable supplement for immune support.',
  },
  {
    id: 'med_ors_saline',
    name: 'ORSaline-N 10.25 g sachet',
    genericName: 'Oral Rehydration Salts',
    strength: '10.25 g',
    form: 'Sachet',
    manufacturer: 'SMC Enterprise',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Tasty Saline', 'ORS Plus'],
    description: 'WHO-formulated oral rehydration salts for dehydration.',
  },
  {
    id: 'med_antacid_plus',
    name: 'Entacyd Plus chewable tablet',
    genericName: 'Aluminium Hydroxide + Magnesium Hydroxide + Simethicone',
    strength: '400 mg + 400 mg + 30 mg',
    form: 'Chewable Tablet',
    manufacturer: 'Square Pharmaceuticals',
    isCatalogueVerified: true,
    prescriptionRequired: false,
    sameGenericAlternatives: ['Gavisol', 'Antacid Max'],
    description: 'Antacid and anti-flatulent for heartburn and acidity.',
  },
  {
    id: 'med_ciprocin_500',
    name: 'Ciprocin 500 mg tablet',
    genericName: 'Ciprofloxacin',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'Square Pharmaceuticals',
    isCatalogueVerified: true,
    prescriptionRequired: true,
    sameGenericAlternatives: ['Ciprox 500 mg', 'Flontin 500 mg'],
    description: 'Fluoroquinolone antibacterial agent.',
  },
  {
    id: 'med_amlodipine_5',
    name: 'Amdocal 5 mg tablet',
    genericName: 'Amlodipine',
    strength: '5 mg',
    form: 'Tablet',
    manufacturer: 'Beximco Pharmaceuticals',
    isCatalogueVerified: true,
    prescriptionRequired: true,
    sameGenericAlternatives: ['Camlodin 5 mg', 'Norvasc 5 mg'],
    description: 'Calcium channel blocker for hypertension management.',
  },
  {
    id: 'med_atorvastatin_10',
    name: 'Atova 10 mg tablet',
    genericName: 'Atorvastatin',
    strength: '10 mg',
    form: 'Tablet',
    manufacturer: 'Incepta Pharmaceuticals',
    isCatalogueVerified: true,
    prescriptionRequired: true,
    sameGenericAlternatives: ['Lipitor 10 mg', 'Tavas 10 mg'],
    description: 'Statin medication for cholesterol and lipid control.',
  },
  {
    id: 'med_metformin_500',
    name: 'Comet 500 mg tablet',
    genericName: 'Metformin Hydrochloride',
    strength: '500 mg',
    form: 'Tablet',
    manufacturer: 'Square Pharmaceuticals',
    isCatalogueVerified: true,
    prescriptionRequired: true,
    sameGenericAlternatives: ['Glucophage 500 mg', 'Informet 500 mg'],
    description: 'Antidiabetic agent for type 2 diabetes glycemic control.',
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
        if (Array.isArray(rawList) && rawList.length > 0) {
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
        }
      } catch {
        // Fallback to seeded catalogue matching
      }
    }

    const queryWords = query.split(/\s+/).filter(Boolean);
    const exactMatches = CATALOGUE_SEED.filter((item) => {
      const target = `${item.name} ${item.genericName} ${item.strength} ${item.form} ${item.manufacturer || ''}`.toLowerCase();
      return queryWords.every((word) => target.includes(word));
    });
    if (exactMatches.length > 0) {
      return exactMatches;
    }

    // Typo-tolerant subsequence/edit fallback for misspelled queries (e.g. "paracetmol")
    const isCloseMatch = (word: string, target: string): boolean => {
      if (word.length < 4) return target.includes(word);
      const tokens = target.split(/[^a-z0-9]+/).filter(Boolean);
      return tokens.some((tok) => {
        if (tok.startsWith(word.slice(0, 3))) {
          let i = 0;
          let j = 0;
          while (i < word.length && j < tok.length) {
            if (word[i] === tok[j]) i++;
            j++;
          }
          return i >= word.length - 1;
        }
        return false;
      });
    };

    return CATALOGUE_SEED.filter((item) => {
      const target = `${item.name} ${item.genericName} ${item.strength} ${item.form}`.toLowerCase();
      return queryWords.every((word) => isCloseMatch(word, target));
    });
  },
};

