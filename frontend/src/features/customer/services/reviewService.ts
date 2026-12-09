// frontend/src/features/customer/services/reviewService.ts
import { api } from '../../../services/api';
import { isMockApiEnabled } from '../../../services/pharmacyService';

export interface PharmacyReviewItem {
  id: string;
  customerId: string;
  customerName: string;
  pharmacyId: string;
  rating: number;
  comment: string;
  moderationStatus: 'approved' | 'pending' | 'hidden';
  createdAt: string;
}

export interface PharmacyReviewsSummary {
  averageRating: number;
  totalCount: number;
  reviews: PharmacyReviewItem[];
}

const MOCK_REVIEWS_KEY = 'medifind_mock_pharmacy_reviews';

function readMockReviews(): PharmacyReviewItem[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(MOCK_REVIEWS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PharmacyReviewItem[]) : [];
  } catch {
    return [];
  }
}

function writeMockReviews(items: PharmacyReviewItem[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(MOCK_REVIEWS_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

export const reviewService = {
  async getPharmacyReviews(pharmacyId: string): Promise<PharmacyReviewsSummary> {
    if (isMockApiEnabled()) {
      const list = readMockReviews().filter(
        (r) => r.pharmacyId === pharmacyId && r.moderationStatus === 'approved'
      );
      const totalCount = list.length;
      const averageRating =
        totalCount > 0
          ? Math.round((list.reduce((sum, r) => sum + r.rating, 0) / totalCount) * 10) / 10
          : 0;
      return { averageRating, totalCount, reviews: list };
    }
    const res = await api.get(`/v1/reviews/pharmacy/${encodeURIComponent(pharmacyId)}`);
    return (
      res.data?.data || {
        averageRating: 0,
        totalCount: 0,
        reviews: [],
      }
    );
  },

  async createReview(payload: {
    pharmacyId: string;
    rating: number;
    comment?: string;
  }): Promise<PharmacyReviewItem> {
    if (isMockApiEnabled()) {
      let customerId = 'guest';
      let customerName = 'Customer';
      try {
        const rawUser = localStorage.getItem('user');
        if (rawUser) {
          const parsed = JSON.parse(rawUser) as { id?: string; name?: string };
          if (parsed?.id) customerId = parsed.id;
          if (parsed?.name) customerName = parsed.name;
        }
      } catch {
        // ignore
      }
      const created: PharmacyReviewItem = {
        id: `rev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        customerId,
        customerName,
        pharmacyId: payload.pharmacyId,
        rating: payload.rating,
        comment: payload.comment?.trim() || '',
        moderationStatus: 'approved',
        createdAt: new Date().toISOString(),
      };
      const existing = readMockReviews();
      writeMockReviews([created, ...existing]);
      return created;
    }
    const res = await api.post('/v1/reviews', payload);
    return res.data?.data;
  },

  async deleteReview(reviewId: string): Promise<void> {
    if (isMockApiEnabled()) {
      const existing = readMockReviews();
      writeMockReviews(existing.filter((r) => r.id !== reviewId));
      return;
    }
    await api.delete(`/v1/reviews/${encodeURIComponent(reviewId)}`);
  },
};
