// backend/src/services/privacyRequestService.ts
import { Types } from 'mongoose';
import {
  PrivacyRequest,
  type PrivacyRequestStatus,
  type PrivacyRequestType,
} from '../models/PrivacyRequest';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';
import { isFailClosedEnvironment } from '../config/env';
import { ApplicationError } from '../utils/errors';

export interface PrivacyRequestDTO {
  id: string;
  requesterId: string;
  requesterName: string;
  requesterEmail: string;
  requestType: PrivacyRequestType;
  submittedAt: string;
  status: PrivacyRequestStatus;
  notes?: string;
  reviewNotes?: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

const VALID_TYPES: PrivacyRequestType[] = ['data_export', 'account_deletion', 'data_correction'];
const VALID_STATUSES: PrivacyRequestStatus[] = [
  'pending',
  'under_review',
  'approved_for_retention',
  'completed',
  'rejected',
];

const inMemoryPrivacyRequests = new Map<string, PrivacyRequestDTO>();

function formatPrivacyDoc(doc: any): PrivacyRequestDTO {
  return {
    id: String(doc._id || doc.id),
    requesterId: String(doc.requesterId),
    requesterName: String(doc.requesterName),
    requesterEmail: String(doc.requesterEmail),
    requestType: doc.requestType,
    submittedAt: doc.submittedAt
      ? new Date(doc.submittedAt).toISOString()
      : doc.createdAt
      ? new Date(doc.createdAt).toISOString()
      : new Date().toISOString(),
    status: doc.status || 'pending',
    notes: doc.notes || undefined,
    reviewNotes: doc.reviewNotes || undefined,
    reviewedBy: doc.reviewedBy || undefined,
    reviewedAt: doc.reviewedAt ? new Date(doc.reviewedAt).toISOString() : undefined,
  };
}

export async function createPrivacyRequest(params: {
  requesterId: string;
  requesterName: string;
  requesterEmail: string;
  requestType: PrivacyRequestType;
  notes?: string;
}): Promise<PrivacyRequestDTO> {
  assertDatabaseAvailable();
  if (!VALID_TYPES.includes(params.requestType)) {
    throw new ApplicationError('Invalid privacy request type.', 'VALIDATION_ERROR', 422);
  }

  const submittedAt = new Date();
  if (isDatabaseConnected()) {
    const doc = await PrivacyRequest.create({
      requesterId: params.requesterId,
      requesterName: params.requesterName.trim() || 'User',
      requesterEmail: params.requesterEmail.trim().toLowerCase(),
      requestType: params.requestType,
      notes: params.notes?.trim() || undefined,
      status: 'pending',
      submittedAt,
    });
    return formatPrivacyDoc(doc);
  }

  if (isFailClosedEnvironment()) {
    assertDatabaseAvailable();
  }

  const id = `priv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const record: PrivacyRequestDTO = {
    id,
    requesterId: params.requesterId,
    requesterName: params.requesterName.trim() || 'User',
    requesterEmail: params.requesterEmail.trim().toLowerCase(),
    requestType: params.requestType,
    submittedAt: submittedAt.toISOString(),
    status: 'pending',
    notes: params.notes?.trim() || undefined,
  };
  inMemoryPrivacyRequests.set(id, record);
  return record;
}

export async function listMyPrivacyRequests(requesterId: string): Promise<PrivacyRequestDTO[]> {
  assertDatabaseAvailable();
  if (isDatabaseConnected()) {
    const docs = await PrivacyRequest.find({ requesterId })
      .sort({ submittedAt: -1 })
      .limit(30)
      .lean();
    return docs.map(formatPrivacyDoc);
  }

  if (isFailClosedEnvironment()) {
    assertDatabaseAvailable();
  }

  return Array.from(inMemoryPrivacyRequests.values())
    .filter((r) => r.requesterId === requesterId)
    .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
}

export async function listAllPrivacyRequests(): Promise<PrivacyRequestDTO[]> {
  assertDatabaseAvailable();
  if (isDatabaseConnected()) {
    const docs = await PrivacyRequest.find({})
      .sort({ submittedAt: -1 })
      .limit(100)
      .lean();
    return docs.map(formatPrivacyDoc);
  }

  if (isFailClosedEnvironment()) {
    assertDatabaseAvailable();
  }

  return Array.from(inMemoryPrivacyRequests.values()).sort(
    (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
  );
}

export async function reviewPrivacyRequest(params: {
  requestId: string;
  status: PrivacyRequestStatus;
  reviewNotes: string;
  reviewedBy: string;
}): Promise<PrivacyRequestDTO> {
  assertDatabaseAvailable();
  if (!VALID_STATUSES.includes(params.status)) {
    throw new ApplicationError('Invalid privacy request status.', 'VALIDATION_ERROR', 422);
  }
  const cleanNotes = params.reviewNotes.trim();
  if (!cleanNotes) {
    throw new ApplicationError('Review notes are required.', 'VALIDATION_ERROR', 422);
  }

  const now = new Date();
  if (isDatabaseConnected()) {
    if (!Types.ObjectId.isValid(params.requestId)) {
      throw new ApplicationError('Privacy request not found.', 'NOT_FOUND', 404);
    }
    const updated = await PrivacyRequest.findByIdAndUpdate(
      params.requestId,
      {
        $set: {
          status: params.status,
          reviewNotes: cleanNotes,
          reviewedBy: params.reviewedBy,
          reviewedAt: now,
        },
      },
      { new: true }
    ).lean();
    if (!updated) {
      throw new ApplicationError('Privacy request not found.', 'NOT_FOUND', 404);
    }
    return formatPrivacyDoc(updated);
  }

  if (isFailClosedEnvironment()) {
    assertDatabaseAvailable();
  }

  const existing = inMemoryPrivacyRequests.get(params.requestId);
  if (!existing) {
    throw new ApplicationError('Privacy request not found.', 'NOT_FOUND', 404);
  }
  const next: PrivacyRequestDTO = {
    ...existing,
    status: params.status,
    reviewNotes: cleanNotes,
    reviewedBy: params.reviewedBy,
    reviewedAt: now.toISOString(),
  };
  inMemoryPrivacyRequests.set(params.requestId, next);
  return next;
}

export function clearInMemoryPrivacyRequests(): void {
  inMemoryPrivacyRequests.clear();
}
