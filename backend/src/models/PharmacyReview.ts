// backend/src/models/PharmacyReview.ts
import mongoose, { Document, Model, Schema } from 'mongoose';

export type ReviewModerationStatus = 'approved' | 'pending' | 'hidden';

export interface IPharmacyReview extends Document {
  customerId: string;
  customerName: string;
  pharmacyId: string;
  rating: number;
  comment: string;
  moderationStatus: ReviewModerationStatus;
  createdAt: Date;
  updatedAt: Date;
}

const PharmacyReviewSchema = new Schema<IPharmacyReview>(
  {
    customerId: { type: String, required: true, index: true },
    customerName: { type: String, required: true, trim: true },
    pharmacyId: { type: String, required: true, index: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, default: '', trim: true, maxlength: 600 },
    moderationStatus: {
      type: String,
      enum: ['approved', 'pending', 'hidden'],
      default: 'approved',
      index: true,
    },
  },
  { timestamps: true }
);

PharmacyReviewSchema.index({ pharmacyId: 1, moderationStatus: 1, createdAt: -1 });

export const PharmacyReview: Model<IPharmacyReview> =
  mongoose.models.PharmacyReview ||
  mongoose.model<IPharmacyReview>('PharmacyReview', PharmacyReviewSchema);
