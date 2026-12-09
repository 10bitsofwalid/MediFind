// backend/src/services/reviewService.ts
import { PharmacyReview } from '../models/PharmacyReview';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';

export interface PharmacyReviewDTO {
  id: string;
  customerId: string;
  customerName: string;
  pharmacyId: string;
  rating: number;
  comment: string;
  moderationStatus: 'approved' | 'pending' | 'hidden';
  createdAt: string;
}

const inMemoryReviews = new Map<string, PharmacyReviewDTO[]>();

function useInMemoryFallback(): boolean {
  return (
    !isDatabaseConnected() &&
    process.env.NODE_ENV !== 'test' &&
    !process.env.JEST_WORKER_ID
  );
}

export class ReviewService {
  async getPharmacyReviews(pharmacyId: string): Promise<{
    averageRating: number;
    totalCount: number;
    reviews: PharmacyReviewDTO[];
  }> {
    assertDatabaseAvailable();

    let reviews: PharmacyReviewDTO[] = [];
    if (useInMemoryFallback()) {
      reviews = (inMemoryReviews.get(pharmacyId) || []).filter(
        (r) => r.moderationStatus === 'approved'
      );
    } else {
      const docs = await PharmacyReview.find({
        pharmacyId,
        moderationStatus: 'approved',
      })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean();

      reviews = docs.map((d: any) => ({
        id: String(d._id),
        customerId: String(d.customerId),
        customerName: d.customerName,
        pharmacyId: String(d.pharmacyId),
        rating: Number(d.rating),
        comment: d.comment || '',
        moderationStatus: d.moderationStatus,
        createdAt: new Date(d.createdAt).toISOString(),
      }));
    }

    const totalCount = reviews.length;
    const averageRating =
      totalCount > 0
        ? Number((reviews.reduce((sum, r) => sum + r.rating, 0) / totalCount).toFixed(1))
        : 0;

    return { averageRating, totalCount, reviews };
  }

  async createReview(
    customerId: string,
    customerName: string,
    data: { pharmacyId: string; rating: number; comment?: string }
  ): Promise<PharmacyReviewDTO> {
    assertDatabaseAvailable();
    const pharmacyId = String(data.pharmacyId || '').trim();
    const rating = Number(data.rating);
    const comment = String(data.comment || '').trim();

    if (!pharmacyId || !Number.isFinite(rating) || rating < 1 || rating > 5) {
      const err = new Error('pharmacyId and rating (1-5) are required.');
      (err as any).status = 400;
      throw err;
    }

    if (useInMemoryFallback()) {
      const record: PharmacyReviewDTO = {
        id: `rev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        customerId,
        customerName: customerName || 'Verified Customer',
        pharmacyId,
        rating: Math.round(rating),
        comment,
        moderationStatus: 'approved',
        createdAt: new Date().toISOString(),
      };
      const existing = inMemoryReviews.get(pharmacyId) || [];
      inMemoryReviews.set(pharmacyId, [record, ...existing]);
      return record;
    }

    const created = await PharmacyReview.create({
      customerId,
      customerName: customerName || 'Verified Customer',
      pharmacyId,
      rating: Math.round(rating),
      comment,
      moderationStatus: 'approved',
    });

    return {
      id: String(created._id),
      customerId: String(created.customerId),
      customerName: created.customerName,
      pharmacyId: String(created.pharmacyId),
      rating: created.rating,
      comment: created.comment,
      moderationStatus: created.moderationStatus,
      createdAt: new Date(created.createdAt).toISOString(),
    };
  }

  async deleteReview(customerId: string, reviewId: string): Promise<string | null> {
    assertDatabaseAvailable();
    if (useInMemoryFallback()) {
      for (const [pharmaId, list] of inMemoryReviews.entries()) {
        const filtered = list.filter((r) => !(r.id === reviewId && r.customerId === customerId));
        if (filtered.length !== list.length) {
          inMemoryReviews.set(pharmaId, filtered);
          return pharmaId;
        }
      }
      const err = new Error('Review not found or access denied.');
      (err as any).status = 404;
      throw err;
    }

    const deleted = await PharmacyReview.findOneAndDelete({ _id: reviewId, customerId });
    if (!deleted) {
      const err = new Error('Review not found or access denied.');
      (err as any).status = 404;
      throw err;
    }
    return deleted.pharmacyId ? String(deleted.pharmacyId) : null;
  }
}

export const reviewService = new ReviewService();
