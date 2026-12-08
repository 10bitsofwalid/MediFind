// backend/src/models/AuditLog.ts
import mongoose, { Document, Model, Schema, Types } from 'mongoose';

export type AuditActionType =
  | 'VERIFY_PHARMACY'
  | 'REJECT_PHARMACY'
  | 'SUSPEND_PHARMACY'
  | 'REACTIVATE_PHARMACY'
  | 'UPDATE_PHARMACY_STATUS'
  | 'CREATE_MEDICINE'
  | 'UPDATE_MEDICINE'
  | 'ACTIVATE_MEDICINE'
  | 'DEACTIVATE_MEDICINE'
  | 'RESOLVE_REPORT'
  | 'ACKNOWLEDGE_REPORT'
  | 'UPDATE_THRESHOLDS'
  | 'EXPORT_DATA'
  | 'REVIEW_PRIVACY_REQUEST';

export interface IAuditLog extends Document {
  actor: string;
  actorId?: Types.ObjectId | string | null;
  actorRole: string;
  action: AuditActionType | string;
  actionLabel: string;
  target: string;
  targetId?: string | null;
  targetType?: 'pharmacy' | 'medicine' | 'report' | 'setting' | 'user' | 'export' | string;
  reason?: string;
  outcome?: string;
  metadata?: Record<string, unknown>;
  timestamp: Date;
  isSynthetic?: boolean;
  isDemoData?: boolean;
  demoSeedBatchId?: string | null;
  seedVersion?: string | null;
}

export const AuditLogSchema = new Schema<IAuditLog>(
  {
    actor: {
      type: String,
      required: true,
      trim: true,
    },
    actorId: {
      type: Schema.Types.Mixed,
      ref: 'User',
      default: null,
    },
    actorRole: {
      type: String,
      required: true,
      default: 'ADMIN',
      trim: true,
      uppercase: true,
    },
    action: {
      type: String,
      required: true,
      trim: true,
    },
    actionLabel: {
      type: String,
      required: true,
      trim: true,
    },
    target: {
      type: String,
      required: true,
      trim: true,
    },
    targetId: {
      type: String,
      trim: true,
      default: null,
    },
    targetType: {
      type: String,
      trim: true,
    },
    reason: {
      type: String,
      trim: true,
    },
    outcome: {
      type: String,
      trim: true,
    },
    metadata: {
      type: Schema.Types.Mixed,
    },
    timestamp: {
      type: Date,
      default: Date.now,
      required: true,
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
    timestamps: false,
    versionKey: false,
  }
);

/**
 * Append-Only Immutability Guardrails:
 * AuditLog records governance & trust decisions and must NEVER be modified or deleted.
 */
AuditLogSchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error('AuditLog is append-only and existing entries cannot be modified.');
  }
});

const immutableUpdateOps = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'findByIdAndUpdate',
  'replaceOne',
];
for (const op of immutableUpdateOps) {
  AuditLogSchema.pre(op as any, function () {
    throw new Error(`AuditLog is append-only and cannot be modified via ${op}.`);
  });
}

const immutableDeleteOps = [
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
  'findByIdAndDelete',
  'findOneAndRemove',
  'findByIdAndRemove',
];
for (const op of immutableDeleteOps) {
  AuditLogSchema.pre(op as any, function () {
    throw new Error(`AuditLog is append-only and cannot be deleted via ${op}.`);
  });
}

AuditLogSchema.index({ timestamp: -1 }, { name: 'idx_audit_log_timestamp_desc' });
AuditLogSchema.index({ action: 1, timestamp: -1 }, { name: 'idx_audit_log_action_timestamp' });
AuditLogSchema.index({ targetId: 1, timestamp: -1 }, { name: 'idx_audit_log_target_timestamp' });

export const AuditLog: Model<IAuditLog> =
  mongoose.models.AuditLog || mongoose.model<IAuditLog>('AuditLog', AuditLogSchema);
