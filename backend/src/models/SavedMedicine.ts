// backend/src/models/SavedMedicine.ts
import mongoose, { Document, Model, Schema } from 'mongoose';

export interface ISavedMedicine extends Document {
  customerId: string;
  medicineId: string;
  medicineName: string;
  genericName: string;
  strength?: string;
  form?: string;
  createdAt: Date;
  updatedAt: Date;
}

const SavedMedicineSchema = new Schema<ISavedMedicine>(
  {
    customerId: {
      type: String,
      required: true,
      index: true,
    },
    medicineId: {
      type: String,
      required: true,
      trim: true,
    },
    medicineName: {
      type: String,
      required: true,
      trim: true,
    },
    genericName: {
      type: String,
      default: '',
      trim: true,
    },
    strength: {
      type: String,
      default: '',
      trim: true,
    },
    form: {
      type: String,
      default: '',
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// Prevent duplicate saved entries for the same customer and medicine
SavedMedicineSchema.index({ customerId: 1, medicineId: 1 }, { unique: true });

export const SavedMedicine: Model<ISavedMedicine> =
  mongoose.models.SavedMedicine ||
  mongoose.model<ISavedMedicine>('SavedMedicine', SavedMedicineSchema);
