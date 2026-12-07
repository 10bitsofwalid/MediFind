// frontend/src/features/customer/utils/i18n.ts
export type SupportedLocale = 'en' | 'bn';

const STORAGE_KEY = 'medifind_locale';

export function getSavedLocale(): SupportedLocale {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return val === 'bn' ? 'bn' : 'en';
  } catch {
    return 'en';
  }
}

export function saveLocale(locale: SupportedLocale): void {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // ignore
  }
}

export const CUSTOMER_COPY: Record<
  SupportedLocale,
  {
    badge: string;
    heroLine1: string;
    heroLine2: string;
    heroDesc: string;
    quickSearch: string;
    recent: string;
    clear: string;
  }
> = {
  en: {
    badge: 'Medicine Availability Near You',
    heroLine1: 'Find the medicine.',
    heroLine2: 'Find a nearby pharmacy.',
    heroDesc:
      'Search by brand or generic name, check pharmacy-reported availability and freshness timestamps, then compare distance and opening hours.',
    quickSearch: 'Quick search:',
    recent: 'Recent:',
    clear: 'Clear',
  },
  bn: {
    badge: 'আপনার কাছাকাছি ওষুধের প্রাপ্যতা',
    heroLine1: 'ওষুধ খুঁজুন।',
    heroLine2: 'কাছের ফার্মেসি খুঁজে নিন।',
    heroDesc:
      'ব্র্যান্ড বা জেনেরিক নাম দিয়ে অনুসন্ধান করুন, ফার্মেসির স্টক ও আপডেট সময় দেখুন এবং দূরত্ব ও খোলার সময় তুলনা করুন।',
    quickSearch: 'দ্রুত খুঁজুন:',
    recent: 'সাম্প্রতিক:',
    clear: 'মুছুন',
  },
};
