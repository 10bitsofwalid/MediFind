// backend/src/models/DiscrepancyReport.ts
import mongoose, { Document, Model, Schema } from 'mongoose';

export type DiscrepancyIssueType =
  | 'out_of_stock'
  | 'incorrect_quantity'
  | 'wrong_price'
  | 'closed_unannounced'
  | 'other';

export interface IDiscrepancyReport extends Document {
  customerId: string;
  pharmacyId: string;
  pharmacyName: string;
  medicineId: string;
  medicineName: string;
  issueType: DiscrepancyIssueType;
  reportedStatus?: 'out' | 'low' | 'available';
  notes?: string;
  status: 'pending_review' | 'acknowledged' | 'resolved';
  resolutionOutcome?: string;
  resolutionReason?: string;
  resolvedBy?: string | null;
  resolvedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const DiscrepancyReportSchema = new Schema<IDiscrepancyReport>(
  {
    customerId: { type: String, required: true, index: true },
    pharmacyId: { type: String, required: true, index: true },
    pharmacyName: { type: String, required: true, trim: true },
    medicineId: { type: String, required: true, trim: true },
    medicineName: { type: String, required: true, trim: true },
    issueType: {
      type: String,
      enum: ['out_of_stock', 'incorrect_quantity', 'wrong_price', 'closed_unannounced', 'other'],
      required: true,
    },
    reportedStatus: {
      type: String,
      enum: ['out', 'low', 'available'],
    },
    notes: { type: String, trim: true, maxlength: 500 },
    status: {
      type: String,
      enum: ['pending_review', 'acknowledged', 'resolved'],
      default: 'pending_review',
    },
    resolutionOutcome: { type: String, trim: true, maxlength: 500 },
    resolutionReason: { type: String, trim: true, maxlength: 500 },
    resolvedBy: { type: String, trim: true, default: null },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

DiscrepancyReportSchema.index({ customerId: 1, createdAt: -1 });
DiscrepancyReportSchema.index({ status: 1, createdAt: -1 });
DiscrepancyReportSchema.index({ pharmacyId: 1, status: 1 });

export const DiscrepancyReport: Model<IDiscrepancyReport> =
  mongoose.models.DiscrepancyReport ||
  mongoose.model<IDiscrepancyReport>('DiscrepancyReport', DiscrepancyReportSchema);
