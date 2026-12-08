// backend/src/models/StockReport.ts
import mongoose, { Document, Model, Schema, Types } from 'mongoose';

export type StockReportIssueType =
  | 'out_of_stock'
  | 'incorrect_quantity'
  | 'wrong_price'
  | 'closed_unannounced'
  | 'other';

export type StockReportStatus = 'pending_review' | 'acknowledged' | 'resolved';

export interface IStockReport extends Document {
  pharmacyId: Types.ObjectId | string;
  pharmacyName?: string;
  medicineId: Types.ObjectId | string;
  medicineName: string;
  issueType: StockReportIssueType;
  reportedStatus?: 'out' | 'low' | 'available';
  notes?: string;
  reporterId?: Types.ObjectId | string | null;
  reporterEmail?: string;
  status: StockReportStatus;
  resolutionNotes?: string;
  resolutionOutcome?: string;
  resolutionReason?: string;
  resolvedBy?: Types.ObjectId | string | null;
  resolvedByName?: string | null;
  resolvedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const StockReportSchema = new Schema<IStockReport>(
  {
    pharmacyId: {
      type: Schema.Types.Mixed,
      ref: 'Pharmacy',
      required: true,
      index: true,
    },
    pharmacyName: {
      type: String,
      trim: true,
    },
    medicineId: {
      type: Schema.Types.Mixed,
      ref: 'Medicine',
      required: true,
      index: true,
    },
    medicineName: {
      type: String,
      required: true,
      trim: true,
    },
    issueType: {
      type: String,
      enum: ['out_of_stock', 'incorrect_quantity', 'wrong_price', 'closed_unannounced', 'other'],
      required: true,
    },
    reportedStatus: {
      type: String,
      enum: ['out', 'low', 'available'],
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    reporterId: {
      type: Schema.Types.Mixed,
      ref: 'User',
      default: null,
    },
    reporterEmail: {
      type: String,
      trim: true,
      lowercase: true,
    },
    status: {
      type: String,
      enum: ['pending_review', 'acknowledged', 'resolved'],
      default: 'pending_review',
      index: true,
    },
    resolutionNotes: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    resolutionOutcome: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    resolutionReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    resolvedBy: {
      type: Schema.Types.Mixed,
      ref: 'User',
      default: null,
    },
    resolvedByName: {
      type: String,
      trim: true,
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

StockReportSchema.index(
  { pharmacyId: 1, medicineId: 1, status: 1 },
  { name: 'idx_stock_report_pharmacy_medicine_status' }
);
StockReportSchema.index(
  { status: 1, createdAt: -1 },
  { name: 'idx_stock_report_status_created_desc' }
);

export const StockReport: Model<IStockReport> =
  mongoose.models.StockReport || mongoose.model<IStockReport>('StockReport', StockReportSchema);
