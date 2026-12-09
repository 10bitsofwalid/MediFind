// backend/src/realtime/realtimeService.ts
import crypto from 'crypto';
import type { Response } from 'express';

export type RealtimeRole = 'CUSTOMER' | 'PHARMACY' | 'ADMIN' | 'GUEST';

export type RealtimeTopic =
  | 'applications'
  | 'reservations'
  | 'inventory'
  | 'reports'
  | 'pharmacy'
  | 'catalogue'
  | 'settings'
  | 'audit'
  | 'privacy'
  | 'alerts'
  | 'account';

export type RealtimeResourceType =
  | 'pharmacy_application'
  | 'reservation'
  | 'inventory'
  | 'stock_report'
  | 'pharmacy'
  | 'medicine'
  | 'setting'
  | 'audit_log'
  | 'privacy_request'
  | 'alert_subscription'
  | 'review'
  | 'account';

export type RealtimeEventName =
  | 'pharmacy_application.submitted'
  | 'pharmacy_application.updated'
  | 'pharmacy_application.withdrawn'
  | 'pharmacy_application.status_changed'
  | 'reservation.created'
  | 'reservation.updated'
  | 'inventory.updated'
  | 'pharmacy.status_changed'
  | 'pharmacy.updated'
  | 'stock_report.created'
  | 'stock_report.updated'
  | 'medicine.updated'
  | 'settings.updated'
  | 'audit.created'
  | 'privacy_request.created'
  | 'privacy_request.updated'
  | 'restock_alert.triggered'
  | 'restock_alert.updated'
  | 'review.updated'
  | 'saved_medicine.updated'
  | 'search_history.updated'
  | 'user_profile.updated';

export interface RealtimeEventEnvelope<
  T extends Record<string, unknown> = Record<string, unknown>
> {
  id: string;
  event: RealtimeEventName;
  topic: RealtimeTopic;
  resourceId: string;
  resourceType: RealtimeResourceType;
  timestamp: string;
  data: T;
}

export interface RealtimeTarget {
  roles?: RealtimeRole[];
  userIds?: string[];
  pharmacyIds?: string[];
  /**
   * True ONLY for public non-PII signals from verified pharmacies (e.g. stock availability
   * or verified/suspended status transitions) that authenticated customers may receive.
   */
  publicVerifiedCustomerSignal?: boolean;
}

export interface PublishRealtimeEventInput<
  T extends Record<string, unknown> = Record<string, unknown>
> {
  event: RealtimeEventName;
  resourceId: string;
  resourceType: RealtimeResourceType;
  data?: T;
  target: RealtimeTarget;
}

export interface RealtimeClient {
  id: string;
  userId: string;
  role: RealtimeRole;
  pharmacyId: string | null;
  scopedPharmacyId: string | null;
  topics: Set<RealtimeTopic>;
  res: Response;
  heartbeatTimer: NodeJS.Timeout;
  closed: boolean;
}

interface BufferedEvent {
  envelope: RealtimeEventEnvelope;
  target: RealtimeTarget;
  createdAtMs: number;
}

export const ALL_REALTIME_TOPICS: ReadonlySet<RealtimeTopic> = new Set([
  'applications',
  'reservations',
  'inventory',
  'reports',
  'pharmacy',
  'catalogue',
  'settings',
  'audit',
  'privacy',
  'alerts',
  'account',
]);

export const PUBLIC_GUEST_TOPICS: ReadonlySet<RealtimeTopic> = new Set([
  'inventory',
  'pharmacy',
  'catalogue',
  'settings',
]);

export const DEFAULT_TOPICS_BY_ROLE: Record<RealtimeRole, RealtimeTopic[]> = {
  ADMIN: [
    'applications',
    'reservations',
    'inventory',
    'reports',
    'pharmacy',
    'catalogue',
    'settings',
    'audit',
    'privacy',
    'alerts',
    'account',
  ],
  PHARMACY: ['applications', 'reservations', 'inventory', 'reports', 'pharmacy', 'catalogue', 'settings'],
  CUSTOMER: ['reservations', 'inventory', 'reports', 'pharmacy', 'catalogue', 'settings', 'privacy', 'alerts', 'account'],
  GUEST: ['inventory', 'pharmacy', 'catalogue', 'settings'],
};

const EVENT_TO_TOPIC: Record<RealtimeEventName, RealtimeTopic> = {
  'pharmacy_application.submitted': 'applications',
  'pharmacy_application.updated': 'applications',
  'pharmacy_application.withdrawn': 'applications',
  'pharmacy_application.status_changed': 'applications',
  'reservation.created': 'reservations',
  'reservation.updated': 'reservations',
  'inventory.updated': 'inventory',
  'pharmacy.status_changed': 'pharmacy',
  'pharmacy.updated': 'pharmacy',
  'stock_report.created': 'reports',
  'stock_report.updated': 'reports',
  'medicine.updated': 'catalogue',
  'settings.updated': 'settings',
  'audit.created': 'audit',
  'privacy_request.created': 'privacy',
  'privacy_request.updated': 'privacy',
  'restock_alert.triggered': 'alerts',
  'restock_alert.updated': 'alerts',
  'review.updated': 'pharmacy',
  'saved_medicine.updated': 'account',
  'search_history.updated': 'account',
  'user_profile.updated': 'account',
};

const SENSITIVE_DATA_KEYS = new Set([
  'password',
  'passwordHash',
  'token',
  'jwt',
  'secret',
  'authorization',
  'email',
  'reporterEmail',
  'requesterEmail',
  'phone',
  'customerPhone',
  'pickupCode',
]);

const MAX_REPLAY_BUFFER = 200;
const REPLAY_TTL_MS = 5 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 25_000;

const clients = new Map<string, RealtimeClient>();
const replayBuffer: BufferedEvent[] = [];
let eventSequence = 0;

function nextEventId(): string {
  eventSequence += 1;
  return `evt_${Date.now()}_${eventSequence}_${crypto.randomBytes(4).toString('hex')}`;
}

function sanitizeEventData(raw?: Record<string, unknown>): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {};
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (SENSITIVE_DATA_KEYS.has(key)) continue;
    if (value !== undefined) {
      clean[key] = value;
    }
  }
  return clean;
}

function normalizeIdList(ids?: string[]): string[] {
  if (!Array.isArray(ids)) return [];
  return Array.from(
    new Set(
      ids
        .map((id) => (id == null ? '' : String(id).trim()))
        .filter(Boolean)
    )
  );
}

function pruneReplayBuffer(nowMs: number): void {
  while (replayBuffer.length > MAX_REPLAY_BUFFER) {
    replayBuffer.shift();
  }
  while (replayBuffer.length > 0 && nowMs - replayBuffer[0].createdAtMs > REPLAY_TTL_MS) {
    replayBuffer.shift();
  }
}

export function canClientReceiveEvent(
  client: Pick<RealtimeClient, 'userId' | 'role' | 'pharmacyId' | 'scopedPharmacyId' | 'topics'>,
  envelope: RealtimeEventEnvelope,
  target: RealtimeTarget
): boolean {
  if (!client.topics.has(envelope.topic)) {
    return false;
  }

  const targetUserIds = normalizeIdList(target.userIds);
  const targetPharmacyIds = normalizeIdList(target.pharmacyIds);

  if (client.scopedPharmacyId && !targetPharmacyIds.includes(client.scopedPharmacyId)) {
    return false;
  }

  if (client.role === 'ADMIN') {
    return Boolean(target.roles?.includes('ADMIN') || targetUserIds.includes(client.userId));
  }

  if (client.role === 'PHARMACY') {
    if (targetUserIds.includes(client.userId)) {
      return true;
    }
    if (client.pharmacyId && targetPharmacyIds.includes(client.pharmacyId)) {
      return true;
    }
    if (target.roles?.includes('PHARMACY')) {
      return true;
    }
    return false;
  }

  if (client.role === 'CUSTOMER') {
    if (targetUserIds.includes(client.userId)) {
      return true;
    }
    if (target.publicVerifiedCustomerSignal === true) {
      return true;
    }
    return false;
  }

  if (client.role === 'GUEST') {
    if (client.scopedPharmacyId) {
      return false;
    }
    return (
      target.publicVerifiedCustomerSignal === true &&
      PUBLIC_GUEST_TOPICS.has(envelope.topic)
    );
  }

  return false;
}

function writeSseFrame(res: Response, frame: string): boolean {
  try {
    if (res.writableEnded || res.destroyed) {
      return false;
    }
    res.write(frame);
    return true;
  } catch {
    return false;
  }
}

function formatSseEvent(eventName: string, id: string, payload: unknown): string {
  return `id: ${id}\nevent: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
}

export function removeRealtimeClient(clientId: string): void {
  const client = clients.get(clientId);
  if (!client) return;
  client.closed = true;
  clearInterval(client.heartbeatTimer);
  clients.delete(clientId);
}

export function registerRealtimeClient(params: {
  userId: string;
  role: RealtimeRole;
  pharmacyId?: string | null;
  scopedPharmacyId?: string | null;
  topics: RealtimeTopic[];
  res: Response;
  lastEventId?: string | null;
}): RealtimeClient {
  const clientId = `rtc_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const heartbeatTimer = setInterval(() => {
    const existing = clients.get(clientId);
    if (!existing || existing.closed) {
      clearInterval(heartbeatTimer);
      return;
    }
    const ok = writeSseFrame(existing.res, `: keepalive ${Date.now()}\n\n`);
    if (!ok) {
      removeRealtimeClient(clientId);
    }
  }, HEARTBEAT_INTERVAL_MS);

  if (typeof heartbeatTimer.unref === 'function') {
    heartbeatTimer.unref();
  }

  const client: RealtimeClient = {
    id: clientId,
    userId: String(params.userId).trim(),
    role: params.role,
    pharmacyId: params.pharmacyId ? String(params.pharmacyId).trim() : null,
    scopedPharmacyId: params.scopedPharmacyId ? String(params.scopedPharmacyId).trim() : null,
    topics: new Set(params.topics),
    res: params.res,
    heartbeatTimer,
    closed: false,
  };

  clients.set(clientId, client);

  const lastId = params.lastEventId ? String(params.lastEventId).trim() : '';
  let replayStartIdx = -1;
  let replayTruncated = false;

  if (lastId) {
    pruneReplayBuffer(Date.now());
    const idx = replayBuffer.findIndex((item) => item.envelope.id === lastId);
    if (idx >= 0) {
      replayStartIdx = idx + 1;
    } else {
      replayTruncated = true;
    }
  }

  const connectedPayload = {
    connectionId: clientId,
    userId: client.userId,
    role: client.role,
    topics: Array.from(client.topics),
    replayTruncated,
    timestamp: new Date().toISOString(),
  };

  writeSseFrame(
    client.res,
    formatSseEvent('connected', clientId, connectedPayload)
  );

  if (replayStartIdx >= 0) {
    for (let i = replayStartIdx; i < replayBuffer.length; i += 1) {
      const item = replayBuffer[i];
      if (canClientReceiveEvent(client, item.envelope, item.target)) {
        const ok = writeSseFrame(
          client.res,
          formatSseEvent(item.envelope.event, item.envelope.id, item.envelope)
        );
        if (!ok) {
          removeRealtimeClient(clientId);
          break;
        }
      }
    }
  }

  return client;
}

/**
 * Publishes an authorized real-time event envelope to connected SSE clients.
 * Must only be called AFTER the authoritative database write succeeds.
 */
export function publishRealtimeEvent<
  T extends Record<string, unknown> = Record<string, unknown>
>(input: PublishRealtimeEventInput<T>): RealtimeEventEnvelope {
  const nowMs = Date.now();
  const envelope: RealtimeEventEnvelope = {
    id: nextEventId(),
    event: input.event,
    topic: EVENT_TO_TOPIC[input.event],
    resourceId: String(input.resourceId),
    resourceType: input.resourceType,
    timestamp: new Date(nowMs).toISOString(),
    data: sanitizeEventData(input.data),
  };

  const normalizedTarget: RealtimeTarget = {
    roles: input.target.roles ? [...input.target.roles] : undefined,
    userIds: normalizeIdList(input.target.userIds),
    pharmacyIds: normalizeIdList(input.target.pharmacyIds),
    publicVerifiedCustomerSignal: Boolean(input.target.publicVerifiedCustomerSignal),
  };

  replayBuffer.push({
    envelope,
    target: normalizedTarget,
    createdAtMs: nowMs,
  });
  pruneReplayBuffer(nowMs);

  const frame = formatSseEvent(envelope.event, envelope.id, envelope);

  for (const [clientId, client] of clients.entries()) {
    if (client.closed) {
      removeRealtimeClient(clientId);
      continue;
    }

    // Keep newly verified pharmacy owners bound to their new pharmacyId on open connections
    if (
      envelope.event === 'pharmacy_application.status_changed' &&
      client.role === 'PHARMACY' &&
      normalizedTarget.userIds?.includes(client.userId) &&
      typeof envelope.data.pharmacyId === 'string' &&
      envelope.data.pharmacyId
    ) {
      client.pharmacyId = envelope.data.pharmacyId;
    }

    if (!canClientReceiveEvent(client, envelope, normalizedTarget)) {
      continue;
    }

    const ok = writeSseFrame(client.res, frame);
    if (!ok) {
      removeRealtimeClient(clientId);
    }
  }

  return envelope;
}

export function getActiveRealtimeClientCount(): number {
  return clients.size;
}

export function closeAllRealtimeClients(): void {
  for (const clientId of Array.from(clients.keys())) {
    const client = clients.get(clientId);
    if (client) {
      try {
        if (!client.res.writableEnded && !client.res.destroyed) {
          client.res.end();
        }
      } catch {
        // ignore close errors
      }
      removeRealtimeClient(clientId);
    }
  }
}

export function resetRealtimeStateForTests(): void {
  closeAllRealtimeClients();
  replayBuffer.length = 0;
  eventSequence = 0;
}
