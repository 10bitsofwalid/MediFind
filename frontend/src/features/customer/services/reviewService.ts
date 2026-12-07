// frontend/src/features/customer/services/reviewService.ts
import { api } from '../../../services/api';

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

export const reviewService = {
  async getPharmacyReviews(pharmacyId: string): Promise<PharmacyReviewsSummary> {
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
    const res = await api.post('/v1/reviews', payload);
    return res.data?.data;
  },

  async deleteReview(reviewId: string): Promise<void> {
    await api.delete(`/v1/reviews/${encodeURIComponent(reviewId)}`);
  },
};
