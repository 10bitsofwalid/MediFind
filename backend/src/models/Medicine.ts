// backend/src/models/Medicine.ts
// Merged: Jawad (customer catalogue) + main (pharmacy-ops inventory)
// Unified schema supports both customer discovery and pharmacy inventory management
import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IMedicine extends Document {
  id?: string;
  // Jawad fields
  brandName?: string;
  // main uses 'name' as primary display name
  name?: string;
  genericName: string;
  // Jawad uses 'dosageForm'; main uses 'form'
  dosageForm?: string;
  form?: string;
  strength: string;
  manufacturer?: string;
  category?: string;
  description?: string;
  prescriptionRequired?: boolean;
  active: boolean;
  source?: string;
  isSynthetic?: boolean;
  isDemoData?: boolean;
  demoSeedBatchId?: string | null;
  seedVersion?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export const MedicineSchema = new Schema<IMedicine>(
  {
    id: {
      type: String,
      trim: true,
    },
    brandName: {
      type: String,
      trim: true,
      index: true,
    },
    name: {
      type: String,
      trim: true,
    },
    genericName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    dosageForm: {
      type: String,
      trim: true,
    },
    form: {
      type: String,
      trim: true,
    },
    strength: {
      type: String,
      required: true,
      trim: true,
    },
    manufacturer: {
      type: String,
      trim: true,
    },
    category: {
      type: String,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    prescriptionRequired: {
      type: Boolean,
      default: false,
    },
    active: {
      type: Boolean,
      default: true,
      index: true,
    },
    source: {
      type: String,
      trim: true,
    },
    isSynthetic: {
      type: Boolean,
      default: false,
    },
    isDemoData: {
      type: Boolean,
      default: false,
    },
    demoSeedBatchId: {
      type: String,
      trim: true,
      default: null,
    },
    seedVersion: {
      type: String,
      trim: true,
      default: null,
    },
  },
  {
    timestamps: true,
    id: false,
  }
);

// Compound text index for fuzzy/token deterministic matching (customer search)
MedicineSchema.index({ brandName: 'text', genericName: 'text', name: 'text', strength: 'text' });
MedicineSchema.index({ active: 1, form: 1 }, { name: 'idx_medicine_active_form' });
MedicineSchema.index({ active: 1, brandName: 1 }, { name: 'idx_medicine_active_brand' });
MedicineSchema.index(
  { genericName: 1, active: 1, brandName: 1 },
  { name: 'idx_medicine_generic_active_brand' }
);
MedicineSchema.index({ id: 1 }, { sparse: true, name: 'idx_medicine_slug_id' });

export const Medicine: Model<IMedicine> =
  mongoose.models.Medicine || mongoose.model<IMedicine>('Medicine', MedicineSchema);
