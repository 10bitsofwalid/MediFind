// backend/src/models/SearchHistory.ts
import mongoose, { Document, Model, Schema } from 'mongoose';

export interface ISearchHistory extends Document {
  customerId: string;
  query: string;
  area?: string;
  medicineId?: string;
  searchedAt: Date;
}

const SearchHistorySchema = new Schema<ISearchHistory>(
  {
    customerId: {
      type: String,
      required: true,
      index: true,
    },
    query: {
      type: String,
      required: true,
      trim: true,
    },
    area: {
      type: String,
      default: '',
      trim: true,
    },
    medicineId: {
      type: String,
      default: '',
      trim: true,
    },
    searchedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    timestamps: false,
  }
);

SearchHistorySchema.index({ customerId: 1, searchedAt: -1 });

export const SearchHistory: Model<ISearchHistory> =
  mongoose.models.SearchHistory ||
  mongoose.model<ISearchHistory>('SearchHistory', SearchHistorySchema);
