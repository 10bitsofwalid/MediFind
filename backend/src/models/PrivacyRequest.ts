// backend/src/models/PrivacyRequest.ts
import mongoose, { Document, Model, Schema } from 'mongoose';

export type PrivacyRequestType = 'data_export' | 'account_deletion' | 'data_correction';
export type PrivacyRequestStatus =
  | 'pending'
  | 'under_review'
  | 'approved_for_retention'
  | 'completed'
  | 'rejected';

export interface IPrivacyRequest extends Document {
  requesterId: string;
  requesterName: string;
  requesterEmail: string;
  requestType: PrivacyRequestType;
  notes?: string;
  status: PrivacyRequestStatus;
  reviewNotes?: string;
  reviewedBy?: string | null;
  reviewedAt?: Date | null;
  submittedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const PrivacyRequestSchema = new Schema<IPrivacyRequest>(
  {
    requesterId: { type: String, required: true, index: true },
    requesterName: { type: String, required: true, trim: true },
    requesterEmail: { type: String, required: true, trim: true, lowercase: true },
    requestType: {
      type: String,
      enum: ['data_export', 'account_deletion', 'data_correction'],
      required: true,
    },
    notes: { type: String, trim: true, maxlength: 500 },
    status: {
      type: String,
      enum: ['pending', 'under_review', 'approved_for_retention', 'completed', 'rejected'],
      default: 'pending',
      index: true,
    },
    reviewNotes: { type: String, trim: true, maxlength: 500 },
    reviewedBy: { type: String, trim: true, default: null },
    reviewedAt: { type: Date, default: null },
    submittedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

PrivacyRequestSchema.index({ requesterId: 1, submittedAt: -1 });
PrivacyRequestSchema.index({ status: 1, submittedAt: -1 });

export const PrivacyRequest: Model<IPrivacyRequest> =
  mongoose.models.PrivacyRequest ||
  mongoose.model<IPrivacyRequest>('PrivacyRequest', PrivacyRequestSchema);
