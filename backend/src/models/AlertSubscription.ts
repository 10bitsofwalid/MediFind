// backend/src/models/AlertSubscription.ts
import mongoose, { Document, Schema, Model } from 'mongoose';

export interface IAlertSubscription extends Document {
  customerId: mongoose.Types.ObjectId;
  medicineId: mongoose.Types.ObjectId;
  medicineName: string;
  contactMethod: 'email' | 'phone';
  contactValue: string;
  searchArea: string;
  active: boolean;
  notifiedAt?: Date;
  notifiedPharmacyId?: string;
  notifiedPharmacyName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const AlertSubscriptionSchema = new Schema<IAlertSubscription>(
  {
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    medicineId: {
      type: Schema.Types.ObjectId,
      ref: 'Medicine',
      required: true,
      index: true,
    },
    medicineName: {
      type: String,
      required: true,
      trim: true,
    },
    contactMethod: {
      type: String,
      enum: ['email', 'phone'],
      required: true,
    },
    contactValue: {
      type: String,
      required: true,
      trim: true,
    },
    searchArea: {
      type: String,
      required: true,
      trim: true,
    },
    active: {
      type: Boolean,
      default: true,
      index: true,
    },
    notifiedAt: Date,
    notifiedPharmacyId: { type: String, trim: true },
    notifiedPharmacyName: { type: String, trim: true },
  },
  {
    timestamps: true,
  }
);

// Compound index to prevent duplicate active alerts per user + medicine
AlertSubscriptionSchema.index(
  { customerId: 1, medicineId: 1, active: 1 },
  { unique: false, name: 'idx_alert_customer_medicine_active' }
);
AlertSubscriptionSchema.index(
  { medicineId: 1, active: 1 },
  { name: 'idx_alert_medicine_active' }
);

export const AlertSubscription: Model<IAlertSubscription> =
  mongoose.models.AlertSubscription ||
  mongoose.model<IAlertSubscription>('AlertSubscription', AlertSubscriptionSchema);
