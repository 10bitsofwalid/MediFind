// frontend/src/features/customer/components/PharmacyReviewsSection.tsx
import React, { useEffect, useState } from 'react';
import { Star, MessageSquare, Trash2 } from 'lucide-react';
import { useAuth } from '../../../app/useAuth';
import { useRealtime } from '../../../app/useRealtime';
import { reviewService, type PharmacyReviewsSummary } from '../services/reviewService';

interface PharmacyReviewsSectionProps {
  pharmacyId: string;
  pharmacyName: string;
}

export const PharmacyReviewsSection: React.FC<PharmacyReviewsSectionProps> = ({
  pharmacyId,
  pharmacyName,
}) => {
  const { user } = useAuth();
  const { subscribe, subscribeReconnect } = useRealtime();
  const [summary, setSummary] = useState<PharmacyReviewsSummary>({
    averageRating: 0,
    totalCount: 0,
    reviews: [],
  });
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    reviewService
      .getPharmacyReviews(pharmacyId)
      .then((data) => {
        if (active) setSummary(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pharmacyId]);

  useEffect(() => {
    const refreshReviews = () => {
      reviewService
        .getPharmacyReviews(pharmacyId)
        .then((data) => setSummary(data))
        .catch(() => undefined);
    };

    const unsub = subscribe('review.updated', (env) => {
      const targetPharmacy = typeof env.data?.pharmacyId === 'string' ? env.data.pharmacyId : '';
      if (!targetPharmacy || targetPharmacy === pharmacyId) {
        refreshReviews();
      }
    });
    const unsubReconnect = subscribeReconnect(refreshReviews);
    return () => {
      unsub();
      unsubReconnect();
    };
  }, [pharmacyId, subscribe, subscribeReconnect]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const created = await reviewService.createReview({ pharmacyId, rating, comment });
      setSummary((prev) => {
        const nextReviews = [created, ...prev.reviews];
        const avg = Number(
          (nextReviews.reduce((acc, r) => acc + r.rating, 0) / nextReviews.length).toFixed(1)
        );
        return { averageRating: avg, totalCount: nextReviews.length, reviews: nextReviews };
      });
      setComment('');
      setRating(5);
      setFeedback('Review submitted!');
    } catch {
      setFeedback('Unable to submit review right now.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section
      aria-label={`Customer reviews for ${pharmacyName}`}
      className="card"
      style={{
        padding: '20px',
        borderRadius: 'var(--radius-xl)',
        backgroundColor: 'var(--color-surface-panel)',
        border: '1px solid var(--color-border-default)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <MessageSquare size={17} color="var(--color-action-primary)" aria-hidden="true" />
          <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--color-text-primary)' }}>
            Customer Reviews — {pharmacyName}
          </h3>
        </div>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '13.5px', fontWeight: 700 }}>
          <Star size={14} fill="#f59e0b" color="#f59e0b" aria-hidden="true" />
          <span>{summary.totalCount > 0 ? `${summary.averageRating} (${summary.totalCount})` : 'No ratings yet'}</span>
        </span>
      </div>

      {user?.role === 'CUSTOMER' && (
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '12.5px', fontWeight: 600 }}>Your rating:</span>
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                onClick={() => setRating(star)}
                aria-label={`Rate ${star} out of 5`}
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '2px' }}
              >
                <Star
                  size={18}
                  fill={star <= rating ? '#f59e0b' : 'none'}
                  color={star <= rating ? '#f59e0b' : 'var(--color-text-muted)'}
                />
              </button>
            ))}
          </div>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Share your pickup or service experience..."
            rows={2}
            maxLength={600}
            className="medifind-input"
            style={{ padding: '8px 12px', fontSize: '13px', resize: 'vertical' }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-primary"
              style={{ fontSize: '12.5px', padding: '7px 14px', borderRadius: 'var(--radius-md)' }}
            >
              {isSubmitting ? 'Posting...' : 'Post Review'}
            </button>
            {feedback && <span style={{ fontSize: '12.5px', color: 'var(--color-action-primary)' }}>{feedback}</span>}
          </div>
        </form>
      )}

      {summary.reviews.length === 0 ? (
        <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', margin: 0 }}>
          Be the first customer to review {pharmacyName}.
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {summary.reviews.map((rev) => (
            <div
              key={rev.id}
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border-default)',
                backgroundColor: 'var(--color-surface-canvas)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <strong style={{ fontSize: '13px', color: 'var(--color-text-primary)' }}>{rev.customerName}</strong>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#d97706' }}>★ {rev.rating}/5</span>
                  {user?.id === rev.customerId && (
                    <button
                      type="button"
                      onClick={async () => {
                        await reviewService.deleteReview(rev.id).catch(() => {});
                        setSummary((prev) => {
                          const next = prev.reviews.filter((r) => r.id !== rev.id);
                          const avg =
                            next.length > 0
                              ? Number((next.reduce((a, r) => a + r.rating, 0) / next.length).toFixed(1))
                              : 0;
                          return { averageRating: avg, totalCount: next.length, reviews: next };
                        });
                      }}
                      aria-label="Delete your review"
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-secondary)' }}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
              {rev.comment && (
                <p style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', margin: '5px 0 0' }}>
                  {rev.comment}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
