// frontend/tests/realtimeUpdates.test.mjs
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';

// Allow Node's native TypeScript loader to resolve extensionless relative TS imports
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !path.extname(specifier) &&
      context.parentURL?.startsWith('file:')
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const tsCandidate = path.resolve(parentDir, `${specifier}.ts`);
      if (fs.existsSync(tsCandidate)) {
        return { url: pathToFileURL(tsCandidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

class MemoryStorage {
  constructor() {
    this.map = new Map();
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
  clear() {
    this.map.clear();
  }
}

const localStorageShim = new MemoryStorage();
const dispatchedEvents = [];

globalThis.localStorage = localStorageShim;
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
globalThis.window = {
  location: { pathname: '/pharmacy/dashboard', search: '' },
  dispatchEvent(evt) {
    dispatchedEvents.push(evt);
    return true;
  },
};

const {
  createSseFrameParser,
  createEventDeduplicator,
  computeReconnectDelayMs,
  RealtimeStreamClient,
} = await import('../src/services/realtimeClient.ts');
const { SESSION_EXPIRED_EVENT } = await import('../src/services/api.ts');
const { buildNotificationFromEnvelope } = await import('../src/app/realtimeNotifications.ts');

function createMockSseResponse(chunks, status = 200) {
  const encoder = new TextEncoder();
  let idx = 0;
  return {
    ok: status >= 200 && status < 300,
    status,
    body: {
      getReader() {
        return {
          async read() {
            if (idx >= chunks.length) {
              return { value: undefined, done: true };
            }
            const chunk = chunks[idx++];
            return { value: encoder.encode(chunk), done: false };
          },
        };
      },
    },
  };
}

beforeEach(() => {
  localStorageShim.clear();
  dispatchedEvents.length = 0;
});

test('SSE Frame Parser: parses chunked frames, multi-line data, and ignores keepalive comments', () => {
  const frames = [];
  const parser = createSseFrameParser((frame) => frames.push(frame));

  parser.feed(': keepalive 12345\n\n');
  parser.feed('id: evt_1\nevent: reservation.created\n');
  parser.feed('data: {"id":"evt_1",');
  parser.feed('"event":"reservation.created"}\n\n');

  assert.equal(frames.length, 1);
  assert.equal(frames[0].id, 'evt_1');
  assert.equal(frames[0].event, 'reservation.created');
  assert.equal(frames[0].data, '{"id":"evt_1","event":"reservation.created"}');
});

test('Event Deduplicator: enforces idempotency and bounded capacity', () => {
  const dedup = createEventDeduplicator(3);
  assert.equal(dedup.markSeen('e1'), true);
  assert.equal(dedup.markSeen('e1'), false);
  assert.equal(dedup.markSeen('e2'), true);
  assert.equal(dedup.markSeen('e3'), true);
  assert.equal(dedup.markSeen('e4'), true); // evicts e1
  assert.equal(dedup.size(), 3);
  assert.equal(dedup.hasSeen('e1'), false);
});

test('RealtimeStreamClient: deduplicates duplicate event IDs, reconnects with Last-Event-ID, and triggers onReconnect refresh', async () => {
  const receivedEvents = [];
  const reconnectInfos = [];
  const states = [];
  const seenHeaders = [];

  let callNum = 0;
  const fetchMock = async (_url, init) => {
    seenHeaders.push(init.headers);
    callNum += 1;
    if (callNum === 1) {
      const evt = {
        id: 'evt_dup_1',
        event: 'reservation.created',
        topic: 'reservations',
        resourceId: 'res_1',
        resourceType: 'reservation',
        timestamp: new Date().toISOString(),
        data: { reservationId: 'res_1', medicineName: 'Paracetamol', quantity: 1 },
      };
      return createMockSseResponse([
        'event: connected\ndata: {"connectionId":"c1","replayTruncated":false}\n\n',
        `id: evt_dup_1\nevent: reservation.created\ndata: ${JSON.stringify(evt)}\n\n`,
        // Duplicate delivery on same stream
        `id: evt_dup_1\nevent: reservation.created\ndata: ${JSON.stringify(evt)}\n\n`,
      ]);
    }

    const evt2 = {
      id: 'evt_2',
      event: 'reservation.updated',
      topic: 'reservations',
      resourceId: 'res_1',
      resourceType: 'reservation',
      timestamp: new Date().toISOString(),
      data: { reservationId: 'res_1', status: 'confirmed', medicineName: 'Paracetamol' },
    };
    return createMockSseResponse([
      'event: connected\ndata: {"connectionId":"c2","replayTruncated":false}\n\n',
      // Replayed duplicate + new event
      `id: evt_dup_1\nevent: reservation.created\ndata: ${JSON.stringify({ id: 'evt_dup_1', event: 'reservation.created', topic: 'reservations', resourceId: 'res_1', resourceType: 'reservation', timestamp: new Date().toISOString(), data: {} })}\n\n`,
      `id: evt_2\nevent: reservation.updated\ndata: ${JSON.stringify(evt2)}\n\n`,
    ]);
  };

  localStorageShim.setItem('token', 'jwt_valid_test');
  const client = new RealtimeStreamClient({
    getToken: () => localStorageShim.getItem('token'),
    fetchImpl: fetchMock,
    onStateChange: (s) => states.push(s),
    onEvent: (e) => receivedEvents.push(e),
    onReconnect: (info) => reconnectInfos.push(info),
    maxConsecutiveFailuresBeforeFallback: 2,
  });

  client.start();
  // Wait for initial stream end + 1s reconnect timer + second stream
  await new Promise((r) => setTimeout(r, 1350));
  client.stop();

  assert.equal(receivedEvents.length, 2);
  assert.equal(receivedEvents[0].id, 'evt_dup_1');
  assert.equal(receivedEvents[1].id, 'evt_2');
  assert.equal(reconnectInfos.length >= 1, true);
  assert.equal(seenHeaders[1]['Last-Event-ID'], 'evt_dup_1');
  assert.equal(states.includes('connected'), true);
});

test('RealtimeStreamClient: transitions to fallback polling state when stream service is unavailable', async () => {
  const states = [];
  localStorageShim.setItem('token', 'jwt_valid_test');

  const fetchOffline = async () => {
    throw new Error('Network unavailable');
  };

  const client = new RealtimeStreamClient({
    getToken: () => localStorageShim.getItem('token'),
    fetchImpl: fetchOffline,
    onStateChange: (s) => states.push(s),
    maxConsecutiveFailuresBeforeFallback: 1,
  });

  client.start();
  await new Promise((r) => setTimeout(r, 60));
  client.stop();

  assert.equal(states.includes('fallback'), true);
  assert.equal(computeReconnectDelayMs(0, 0), 1000);
  assert.equal(computeReconnectDelayMs(10, 1), 15000);
});

test('RealtimeStreamClient: handles 401 session expiry without reconnect loop and emits SESSION_EXPIRED_EVENT', async () => {
  let unauthorizedCalls = 0;
  let fetchCalls = 0;
  localStorageShim.setItem('token', 'expired_jwt');
  localStorageShim.setItem('user', '{"id":"u1"}');

  const client = new RealtimeStreamClient({
    getToken: () => localStorageShim.getItem('token'),
    fetchImpl: async () => {
      fetchCalls += 1;
      return createMockSseResponse([], 401);
    },
    onUnauthorized: () => {
      unauthorizedCalls += 1;
    },
  });

  client.start();
  await new Promise((r) => setTimeout(r, 60));

  assert.equal(fetchCalls, 1);
  assert.equal(unauthorizedCalls, 1);
  assert.equal(client.getState(), 'unauthorized');
  assert.equal(localStorageShim.getItem('token'), null);
  assert.equal(dispatchedEvents.some((e) => e.type === SESSION_EXPIRED_EVENT), true);
  client.stop();
});

test('buildNotificationFromEnvelope: enforces role scoping and avoids medical advice or availability guarantees', () => {
  const adminAppNotif = buildNotificationFromEnvelope(
    {
      id: 'evt_a1',
      event: 'pharmacy_application.submitted',
      topic: 'applications',
      resourceId: 'app_1',
      resourceType: 'pharmacy_application',
      timestamp: new Date().toISOString(),
      data: { applicationId: 'app_1', pharmacyName: 'CarePlus Pharmacy', status: 'pending' },
    },
    'ADMIN'
  );
  assert.ok(adminAppNotif);
  assert.equal(adminAppNotif.read, false);
  assert.equal(adminAppNotif.linkTo, '/admin/verification?id=app_1');

  // Customer must not receive admin application notifications
  const custAppNotif = buildNotificationFromEnvelope(
    {
      id: 'evt_a1',
      event: 'pharmacy_application.submitted',
      topic: 'applications',
      resourceId: 'app_1',
      resourceType: 'pharmacy_application',
      timestamp: new Date().toISOString(),
      data: { applicationId: 'app_1', pharmacyName: 'CarePlus Pharmacy' },
    },
    'CUSTOMER'
  );
  assert.equal(custAppNotif, null);

  // Customer confirmation wording never claims guaranteed availability
  const custConfirmNotif = buildNotificationFromEnvelope(
    {
      id: 'evt_r1',
      event: 'reservation.updated',
      topic: 'reservations',
      resourceId: 'res_1',
      resourceType: 'reservation',
      timestamp: new Date().toISOString(),
      data: {
        reservationId: 'res_1',
        pharmacyName: 'CarePlus Pharmacy',
        medicineName: 'Paracetamol 500 mg',
        status: 'confirmed',
      },
    },
    'CUSTOMER'
  );
  assert.ok(custConfirmNotif);
  assert.match(custConfirmNotif.message, /subject to counter verification/i);
  assert.doesNotMatch(custConfirmNotif.message, /guarantee/i);

  // Restock alert notification for Customer
  const restockNotif = buildNotificationFromEnvelope(
    {
      id: 'evt_restock_1',
      event: 'restock_alert.triggered',
      topic: 'alerts',
      resourceId: 'med_1',
      resourceType: 'alert_subscription',
      timestamp: new Date().toISOString(),
      data: {
        medicineId: 'med_1',
        medicineName: 'Paracetamol 500 mg',
        pharmacyName: 'Green Cross Pharmacy',
      },
    },
    'CUSTOMER'
  );
  assert.ok(restockNotif);
  assert.equal(restockNotif.tone, 'success');
  assert.match(restockNotif.message, /Green Cross Pharmacy/);

  // New customer review notification for Pharmacy Owner
  const reviewNotif = buildNotificationFromEnvelope(
    {
      id: 'evt_rev_1',
      event: 'review.updated',
      topic: 'pharmacy',
      resourceId: 'rev_1',
      resourceType: 'review',
      timestamp: new Date().toISOString(),
      data: {
        pharmacyId: 'pharm_1',
        rating: 5,
        action: 'created',
      },
    },
    'PHARMACY'
  );
  assert.ok(reviewNotif);
  assert.equal(reviewNotif.linkTo, '/pharmacy/profile');
});

test('RealtimeStreamClient: supports unauthenticated public guest stream without dispatching session expired', async () => {
  const received = [];
  const states = [];
  const requestedUrls = [];

  const client = new RealtimeStreamClient({
    getToken: () => null,
    publicStream: true,
    fetchImpl: async (url) => {
      requestedUrls.push(String(url));
      return createMockSseResponse([
        'event: connected\ndata: {"connectionId":"pub_1","replayTruncated":false}\n\n',
        `id: evt_pub_1\nevent: medicine.updated\ndata: ${JSON.stringify({
          id: 'evt_pub_1',
          event: 'medicine.updated',
          topic: 'catalogue',
          resourceId: 'med_1',
          resourceType: 'medicine',
          timestamp: new Date().toISOString(),
          data: { medicineId: 'med_1', medicineName: 'Napa 500 mg', active: true },
        })}\n\n`,
      ]);
    },
    onStateChange: (s) => states.push(s),
    onEvent: (e) => received.push(e),
  });

  client.start();
  await new Promise((r) => setTimeout(r, 60));
  client.stop();

  assert.equal(requestedUrls[0], '/api/realtime/public-stream');
  assert.equal(received.length, 1);
  assert.equal(received[0].event, 'medicine.updated');
  assert.equal(states.includes('connected'), true);
  assert.equal(dispatchedEvents.some((e) => e.type === SESSION_EXPIRED_EVENT), false);
});
