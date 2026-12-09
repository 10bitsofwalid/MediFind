// backend/src/services/auditService.ts
import mongoose from 'mongoose';
import { AuditLog, type AuditActionType } from '../models/AuditLog';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';
import { isFailClosedEnvironment } from '../config/env';
import { escapeRegex } from '../utils/queryHelpers';
import { publishRealtimeEvent } from '../realtime/realtimeService';

export interface RecordAuditInput {
  actor?: string;
  actorId?: string | null;
  actorRole?: string;
  action: AuditActionType | string;
  actionLabel?: string;
  target: string;
  targetId?: string | null;
  targetType?: string;
  reason?: string;
  outcome?: string;
  metadata?: Record<string, unknown>;
}

export interface AuditLogView {
  id: string;
  timestamp: string;
  actor: string;
  actorId?: string | null;
  actorRole: string;
  action: string;
  actionLabel: string;
  target: string;
  targetId?: string | null;
  targetType?: string;
  reason?: string;
  outcome?: string;
  isDemo?: boolean;
}

export interface ListAuditFilters {
  page?: number;
  limit?: number;
  action?: string;
  actor?: string;
  targetType?: string;
  search?: string;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

const inMemoryAuditLogs: AuditLogView[] = [];

function formatAuditDoc(doc: any): AuditLogView {
  const ts = doc.timestamp instanceof Date ? doc.timestamp : new Date(doc.timestamp || Date.now());
  return {
    id: String(doc._id || doc.id),
    timestamp: ts.toISOString(),
    actor: String(doc.actor || 'Administrator'),
    actorId: doc.actorId ? String(doc.actorId) : null,
    actorRole: String(doc.actorRole || 'ADMIN'),
    action: String(doc.action),
    actionLabel: String(doc.actionLabel || doc.action),
    target: String(doc.target),
    targetId: doc.targetId ? String(doc.targetId) : null,
    targetType: doc.targetType || undefined,
    reason: doc.reason || undefined,
    outcome: doc.outcome || undefined,
    ...(doc.isSynthetic || doc.isDemoData ? { isDemo: true } : {}),
  };
}

/**
 * Appends an immutable audit event to MongoDB (or in-memory store in dev/test fallback).
 */
export async function recordAuditEvent(input: RecordAuditInput): Promise<AuditLogView> {
  assertDatabaseAvailable();

  const timestamp = new Date();
  const actor = (input.actor || 'Administrator').trim() || 'Administrator';
  const actorRole = (input.actorRole || 'ADMIN').trim().toUpperCase();
  const actionLabel = (input.actionLabel || input.action).trim();
  const target = (input.target || 'Unknown').trim();
  const reason = input.reason?.trim() || undefined;
  const outcome = input.outcome?.trim() || undefined;

  if (isDatabaseConnected()) {
    const doc = await AuditLog.create({
      actor,
      actorId: input.actorId || null,
      actorRole,
      action: input.action,
      actionLabel,
      target,
      targetId: input.targetId || null,
      targetType: input.targetType,
      reason,
      outcome,
      metadata: input.metadata,
      timestamp,
    });
    const view = formatAuditDoc(doc);
    publishRealtimeEvent({
      event: 'audit.created',
      resourceId: view.id,
      resourceType: 'audit_log',
      data: {
        auditId: view.id,
        action: view.action,
        actionLabel: view.actionLabel,
        target: view.target,
        targetType: view.targetType,
        timestamp: view.timestamp,
      },
      target: {
        roles: ['ADMIN'],
      },
    });
    return view;
  }

  if (isFailClosedEnvironment()) {
    assertDatabaseAvailable();
  }

  const entry: AuditLogView = {
    id: new mongoose.Types.ObjectId().toString(),
    timestamp: timestamp.toISOString(),
    actor,
    actorId: input.actorId || null,
    actorRole,
    action: input.action,
    actionLabel,
    target,
    targetId: input.targetId || null,
    targetType: input.targetType,
    reason,
    outcome,
  };
  inMemoryAuditLogs.unshift(entry);
  publishRealtimeEvent({
    event: 'audit.created',
    resourceId: entry.id,
    resourceType: 'audit_log',
    data: {
      auditId: entry.id,
      action: entry.action,
      actionLabel: entry.actionLabel,
      target: entry.target,
      targetType: entry.targetType,
      timestamp: entry.timestamp,
    },
    target: {
      roles: ['ADMIN'],
    },
  });
  return entry;
}

/**
 * Lists append-only audit events with sanitized filtering and pagination.
 */
export async function listAuditEvents(
  filters: ListAuditFilters = {}
): Promise<PaginatedResult<AuditLogView>> {
  assertDatabaseAvailable();

  const page = Math.max(1, filters.page || 1);
  const limit = Math.min(100, Math.max(1, filters.limit || 50));
  const skip = (page - 1) * limit;

  if (isDatabaseConnected()) {
    const query: Record<string, unknown> = {};
    if (filters.action && filters.action !== 'all') {
      query.action = filters.action.trim();
    }
    if (filters.targetType && filters.targetType !== 'all') {
      query.targetType = filters.targetType.trim();
    }
    if (filters.actor) {
      query.actor = new RegExp(escapeRegex(filters.actor.trim()), 'i');
    }
    if (filters.search) {
      const rx = new RegExp(escapeRegex(filters.search.trim()), 'i');
      query.$or = [
        { actor: rx },
        { actionLabel: rx },
        { target: rx },
        { reason: rx },
        { outcome: rx },
      ];
    }

    const [docs, total] = await Promise.all([
      AuditLog.find(query).sort({ timestamp: -1 }).skip(skip).limit(limit).lean(),
      AuditLog.countDocuments(query),
    ]);

    return {
      items: docs.map(formatAuditDoc),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  if (isFailClosedEnvironment()) {
    assertDatabaseAvailable();
  }

  let filtered = [...inMemoryAuditLogs];
  if (filters.action && filters.action !== 'all') {
    filtered = filtered.filter((item) => item.action === filters.action!.trim());
  }
  if (filters.targetType && filters.targetType !== 'all') {
    filtered = filtered.filter((item) => item.targetType === filters.targetType!.trim());
  }
  if (filters.actor) {
    const q = filters.actor.trim().toLowerCase();
    filtered = filtered.filter((item) => item.actor.toLowerCase().includes(q));
  }
  if (filters.search) {
    const q = filters.search.trim().toLowerCase();
    filtered = filtered.filter(
      (item) =>
        item.actor.toLowerCase().includes(q) ||
        item.actionLabel.toLowerCase().includes(q) ||
        item.target.toLowerCase().includes(q) ||
        (item.reason && item.reason.toLowerCase().includes(q)) ||
        (item.outcome && item.outcome.toLowerCase().includes(q))
    );
  }

  const total = filtered.length;
  const items = filtered.slice(skip, skip + limit);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

/**
 * Clears in-memory audit log entries (used exclusively for test isolation).
 */
export function clearInMemoryAuditLogs(): void {
  inMemoryAuditLogs.length = 0;
}
