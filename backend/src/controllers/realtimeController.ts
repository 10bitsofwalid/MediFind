// backend/src/controllers/realtimeController.ts
import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { AuthorizationError } from '../auth/ownership';
import { findPharmacyByOwner } from '../services/pharmacyService';
import { ApplicationError } from '../utils/errors';
import {
  ALL_REALTIME_TOPICS,
  DEFAULT_TOPICS_BY_ROLE,
  PUBLIC_GUEST_TOPICS,
  registerRealtimeClient,
  removeRealtimeClient,
  type RealtimeRole,
  type RealtimeTopic,
} from '../realtime/realtimeService';

function parseRequestedTopics(rawTopics: unknown, role: RealtimeRole): RealtimeTopic[] {
  if (rawTopics === undefined || rawTopics === null || String(rawTopics).trim() === '') {
    return DEFAULT_TOPICS_BY_ROLE[role];
  }

  const rawStr = Array.isArray(rawTopics) ? rawTopics.join(',') : String(rawTopics);
  const parts = rawStr
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);

  if (parts.length === 0) {
    return DEFAULT_TOPICS_BY_ROLE[role];
  }

  const validated: RealtimeTopic[] = [];
  for (const part of parts) {
    if (!ALL_REALTIME_TOPICS.has(part as RealtimeTopic)) {
      throw new ApplicationError(
        `Unsupported realtime subscription topic "${part}".`,
        'VALIDATION_ERROR',
        400
      );
    }
    const topic = part as RealtimeTopic;
    if (role === 'CUSTOMER' && (topic === 'applications' || topic === 'audit')) {
      throw new AuthorizationError(
        'Customer accounts are not authorized to subscribe to restricted administrative channels.',
        'FORBIDDEN',
        403
      );
    }
    if (role === 'PHARMACY' && (topic === 'audit' || topic === 'privacy')) {
      throw new AuthorizationError(
        'Pharmacy accounts are not authorized to subscribe to restricted administrative channels.',
        'FORBIDDEN',
        403
      );
    }
    if (role === 'GUEST' && !PUBLIC_GUEST_TOPICS.has(topic)) {
      throw new AuthorizationError(
        'Public stream only permits non-sensitive public discovery topics.',
        'FORBIDDEN',
        403
      );
    }
    validated.push(topic);
  }

  return Array.from(new Set(validated));
}

export async function streamRealtimeEventsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authUser = req.user;
    if (!authUser || !authUser.userId) {
      throw new AuthorizationError('Authentication required.', 'UNAUTHORIZED', 401);
    }

    const role = authUser.role as RealtimeRole;
    const userId = String(authUser.userId).trim();
    const topics = parseRequestedTopics(req.query.topics, role);

    const requestedUserId =
      typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    if (requestedUserId && role !== 'ADMIN' && requestedUserId !== userId) {
      throw new AuthorizationError(
        'You are not authorized to subscribe to another user’s event stream.',
        'FORBIDDEN',
        403
      );
    }

    const requestedPharmacyId =
      typeof req.query.pharmacyId === 'string' ? req.query.pharmacyId.trim() : '';

    let ownedPharmacyId: string | null = null;
    if (role === 'PHARMACY') {
      const ownedPharmacy = await findPharmacyByOwner(userId).catch(() => null);
      ownedPharmacyId = ownedPharmacy
        ? String((ownedPharmacy as any)._id || (ownedPharmacy as any).id || '')
        : null;
    }

    if (requestedPharmacyId) {
      if (role === 'CUSTOMER') {
        throw new AuthorizationError(
          'Customer accounts cannot subscribe to private pharmacy channels.',
          'FORBIDDEN',
          403
        );
      }
      if (role === 'PHARMACY' && (!ownedPharmacyId || ownedPharmacyId !== requestedPharmacyId)) {
        throw new AuthorizationError(
          'You are not authorized to subscribe to another pharmacy’s private event stream.',
          'PHARMACY_OWNERSHIP_DENIED',
          403
        );
      }
    }

    const headerLastEventId = req.headers['last-event-id'];
    const queryLastEventId =
      typeof req.query.lastEventId === 'string' ? req.query.lastEventId.trim() : '';
    const lastEventId =
      (Array.isArray(headerLastEventId) ? headerLastEventId[0] : headerLastEventId) ||
      queryLastEventId ||
      null;

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof (res as any).flushHeaders === 'function') {
      (res as any).flushHeaders();
    }

    // Disable socket timeout for long-lived SSE connection
    if (req.socket && typeof req.socket.setTimeout === 'function') {
      req.socket.setTimeout(0);
    }

    const client = registerRealtimeClient({
      userId,
      role,
      pharmacyId: ownedPharmacyId,
      scopedPharmacyId: requestedPharmacyId || null,
      topics,
      res,
      lastEventId,
    });

    const cleanup = () => {
      removeRealtimeClient(client.id);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
  } catch (err) {
    next(err);
  }
}

export async function streamPublicRealtimeEventsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const requestedUserId =
      typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    const requestedPharmacyId =
      typeof req.query.pharmacyId === 'string' ? req.query.pharmacyId.trim() : '';
    if (requestedUserId || requestedPharmacyId) {
      throw new AuthorizationError(
        'Public stream cannot subscribe to private user or pharmacy channels.',
        'FORBIDDEN',
        403
      );
    }

    const topics = parseRequestedTopics(req.query.topics, 'GUEST');
    const headerLastEventId = req.headers['last-event-id'];
    const queryLastEventId =
      typeof req.query.lastEventId === 'string' ? req.query.lastEventId.trim() : '';
    const lastEventId =
      (Array.isArray(headerLastEventId) ? headerLastEventId[0] : headerLastEventId) ||
      queryLastEventId ||
      null;

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof (res as any).flushHeaders === 'function') {
      (res as any).flushHeaders();
    }

    if (req.socket && typeof req.socket.setTimeout === 'function') {
      req.socket.setTimeout(0);
    }

    const client = registerRealtimeClient({
      userId: `guest_${crypto.randomBytes(6).toString('hex')}`,
      role: 'GUEST',
      pharmacyId: null,
      scopedPharmacyId: null,
      topics,
      res,
      lastEventId,
    });

    const cleanup = () => {
      removeRealtimeClient(client.id);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
  } catch (err) {
    next(err);
  }
}
