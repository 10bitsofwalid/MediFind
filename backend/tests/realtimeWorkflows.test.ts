// backend/tests/realtimeWorkflows.test.ts
import http from 'http';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/server';
import { signToken } from '../src/utils/jwt';
import {
  clearInMemoryStore as clearInMemoryApplications,
} from '../src/services/pharmacyApplicationService';
import {
  clearInMemoryPharmacyStore,
  seedPharmacy,
} from '../src/services/pharmacyService';
import {
  clearInMemoryStockStore,
  seedMedicine,
  seedStockItem,
} from '../src/services/stockService';
import { clearInMemoryReservations } from '../src/services/reservationService';
import { clearInMemoryAuditLogs } from '../src/services/auditService';
import { clearInMemoryStockReports } from '../src/services/stockReportService';
import { resetSystemSettingsStore } from '../src/services/systemSettingService';
import {
  closeAllRealtimeClients,
  resetRealtimeStateForTests,
  publishRealtimeEvent,
  canClientReceiveEvent,
} from '../src/realtime/realtimeService';
import { Pharmacy } from '../src/models/Pharmacy';
import { Medicine } from '../src/models/Medicine';
import { Stock } from '../src/models/Stock';
import { Reservation } from '../src/models/Reservation';

interface SseEvent {
  id?: string;
  event?: string;
  data: any;
}

interface SseTestClient {
  events: SseEvent[];
  waitForEvent: (predicate: (evt: SseEvent) => boolean, timeoutMs?: number) => Promise<SseEvent>;
  close: () => void;
}

function openSseStream(
  baseUrl: string,
  token: string | null,
  options?: { path?: string; query?: string; lastEventId?: string }
): Promise<SseTestClient> {
  return new Promise((resolve, reject) => {
    const queryStr = options?.query ? `?${options.query}` : '';
    const streamPath = options?.path || '/api/realtime/stream';
    const url = new URL(`${baseUrl}${streamPath}${queryStr}`);
    const headers: Record<string, string> = {
      Accept: 'text/event-stream',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (options?.lastEventId) {
      headers['Last-Event-ID'] = options.lastEventId;
    }

    const events: SseEvent[] = [];
    const waiters: Array<{
      predicate: (evt: SseEvent) => boolean;
      resolve: (evt: SseEvent) => void;
      reject: (err: Error) => void;
      timer: NodeJS.Timeout;
    }> = [];

    let buffer = '';
    let curId: string | undefined;
    let curEvent: string | undefined;
    let dataLines: string[] = [];

    const flushFrame = () => {
      if (curId !== undefined || curEvent !== undefined || dataLines.length > 0) {
        let parsedData: any = dataLines.join('\n');
        try {
          parsedData = JSON.parse(parsedData);
        } catch {
          // keep raw string
        }
        const evt: SseEvent = {
          id: curId,
          event: curEvent,
          data: parsedData,
        };
        events.push(evt);
        for (let i = waiters.length - 1; i >= 0; i -= 1) {
          const w = waiters[i];
          if (w.predicate(evt)) {
            clearTimeout(w.timer);
            waiters.splice(i, 1);
            w.resolve(evt);
          }
        }
      }
      curId = undefined;
      curEvent = undefined;
      dataLines = [];
    };

    const req = http.request(
      url,
      {
        method: 'GET',
        headers,
      },
      (res) => {
        if (res.statusCode !== 200) {
          req.destroy();
          reject(new Error(`SSE_HTTP_${res.statusCode}`));
          return;
        }

        const client: SseTestClient = {
          events,
          waitForEvent(predicate, timeoutMs = 2000) {
            const existing = events.find(predicate);
            if (existing) {
              return Promise.resolve(existing);
            }
            return new Promise((resWait, rejWait) => {
              const timer = setTimeout(() => {
                const idx = waiters.findIndex((w) => w.resolve === resWait);
                if (idx >= 0) waiters.splice(idx, 1);
                rejWait(new Error('Timed out waiting for SSE event'));
              }, timeoutMs);
              waiters.push({ predicate, resolve: resWait, reject: rejWait, timer });
            });
          },
          close() {
            for (const w of waiters) {
              clearTimeout(w.timer);
            }
            waiters.length = 0;
            res.destroy();
            req.destroy();
          },
        };

        let resolvedHandshake = false;
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          buffer += chunk.replace(/\r\n/g, '\n');
          let idx = buffer.indexOf('\n');
          while (idx !== -1) {
            const line = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 1);
            if (line === '') {
              flushFrame();
              if (!resolvedHandshake && events.some((e) => e.event === 'connected')) {
                resolvedHandshake = true;
                resolve(client);
              }
            } else if (!line.startsWith(':')) {
              const colon = line.indexOf(':');
              const field = colon === -1 ? line : line.slice(0, colon);
              const valRaw = colon === -1 ? '' : line.slice(colon + 1);
              const val = valRaw.startsWith(' ') ? valRaw.slice(1) : valRaw;
              if (field === 'id') curId = val;
              else if (field === 'event') curEvent = val;
              else if (field === 'data') dataLines.push(val);
            }
            idx = buffer.indexOf('\n');
          }
        });
      }
    );

    req.on('error', (err) => {
      reject(err);
    });
    req.end();
  });
}

const VALID_APPLICATION_PAYLOAD = {
  name: 'Beacon Synthetic Pharmacy',
  ownerName: 'Dr. Farhana Rahman',
  phone: '+8801711223344',
  email: 'beacon.synthetic@medifind.test',
  streetAddress: '45 Satmasjid Road',
  city: 'Dhaka',
  area: 'Dhanmondi',
  postalCode: '1209',
  formattedAddress: '45 Satmasjid Road, Dhanmondi, Dhaka - 1209',
  licenseNo: 'DGDA-SYN-2026-01',
  issuingAuthority: 'DGDA',
  licenseExpiryDate: '2029-12-31',
  licenseType: 'Retail Pharmacy',
  latitude: 23.7465,
  longitude: 90.376,
  openingHours: 'Mon-Sun: 09:00 - 22:00',
};

describe('MediFind Real-Time SSE Updates, Authorization & Reliability', () => {
  let server: http.Server;
  let baseUrl: string;
  const openClients: SseTestClient[] = [];

  const adminToken = signToken({
    userId: 'admin_rt_1',
    email: 'admin.rt@medifind.test',
    role: 'ADMIN',
  });
  const ownerAToken = signToken({
    userId: 'owner_rt_a',
    email: 'ownera.rt@medifind.test',
    role: 'PHARMACY',
  });
  const ownerBToken = signToken({
    userId: 'owner_rt_b',
    email: 'ownerb.rt@medifind.test',
    role: 'PHARMACY',
  });
  const customerAToken = signToken({
    userId: 'cust_rt_a',
    email: 'custa.rt@medifind.test',
    role: 'CUSTOMER',
  });
  const customerBToken = signToken({
    userId: 'cust_rt_b',
    email: 'custb.rt@medifind.test',
    role: 'CUSTOMER',
  });

  const trackClient = async (
    token: string | null,
    options?: { path?: string; query?: string; lastEventId?: string }
  ): Promise<SseTestClient> => {
    const client = await openSseStream(baseUrl, token, options);
    openClients.push(client);
    return client;
  };

  beforeAll(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(() => {
    while (openClients.length > 0) {
      openClients.pop()?.close();
    }
    resetRealtimeStateForTests();
    jest.restoreAllMocks();
    clearInMemoryApplications();
    clearInMemoryPharmacyStore();
    clearInMemoryStockStore();
    clearInMemoryReservations();
    clearInMemoryAuditLogs();
    clearInMemoryStockReports();
    resetSystemSettingsStore();
  });

  afterAll(async () => {
    closeAllRealtimeClients();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('rejects unauthenticated and invalid-token SSE connections with 401', async () => {
    const noAuth = await request(app).get('/api/realtime/stream');
    expect(noAuth.status).toBe(401);

    const badAuth = await request(app)
      .get('/api/realtime/stream')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(badAuth.status).toBe(401);
  });

  it('enforces role & resource ownership authorization on SSE topic and scope params', async () => {
    await seedPharmacy({
      _id: 'pharm_rt_a',
      ownerId: 'owner_rt_a',
      name: 'Pharmacy A',
      status: 'verified',
    });

    // Customer cannot subscribe to pharmacy applications topic
    const custApps = await request(app)
      .get('/api/realtime/stream?topics=applications')
      .set('Authorization', `Bearer ${customerAToken}`);
    expect(custApps.status).toBe(403);

    // Customer cannot subscribe to a private pharmacy stream
    const custPharm = await request(app)
      .get('/api/realtime/stream?pharmacyId=pharm_rt_a')
      .set('Authorization', `Bearer ${customerAToken}`);
    expect(custPharm.status).toBe(403);

    // Customer cannot subscribe to another user's stream
    const custOtherUser = await request(app)
      .get('/api/realtime/stream?userId=cust_rt_b')
      .set('Authorization', `Bearer ${customerAToken}`);
    expect(custOtherUser.status).toBe(403);

    // Owner B cannot subscribe to Pharmacy A's stream
    const ownerBForA = await request(app)
      .get('/api/realtime/stream?pharmacyId=pharm_rt_a')
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(ownerBForA.status).toBe(403);
  });

  it('notifies ADMIN on pharmacy application submission and notifies owning PHARMACY on status change', async () => {
    const adminStream = await trackClient(adminToken);
    const ownerAStream = await trackClient(ownerAToken);
    const ownerBStream = await trackClient(ownerBToken);
    const customerStream = await trackClient(customerAToken);

    // 1. Owner A submits application
    const submitRes = await request(app)
      .post('/api/owner/pharmacy-applications')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send(VALID_APPLICATION_PAYLOAD);
    expect(submitRes.status).toBe(201);
    const applicationId = submitRes.body.data.applicationId;

    const adminEvt = await adminStream.waitForEvent(
      (e) => e.event === 'pharmacy_application.submitted'
    );
    expect(adminEvt.data.resourceId).toBe(applicationId);
    expect(adminEvt.data.resourceType).toBe('pharmacy_application');
    expect(adminEvt.data.data.status).toBe('pending');
    expect(adminEvt.data.data.pharmacyName).toBe('Beacon Synthetic Pharmacy');
    // Ensure sensitive fields like email/phone are stripped
    expect(adminEvt.data.data.email).toBeUndefined();
    expect(adminEvt.data.data.phone).toBeUndefined();

    // Give streams a brief tick to verify unauthorized listeners received nothing
    await new Promise((r) => setTimeout(r, 80));
    expect(ownerBStream.events.filter((e) => e.event === 'pharmacy_application.submitted')).toHaveLength(0);
    expect(customerStream.events.filter((e) => e.event === 'pharmacy_application.submitted')).toHaveLength(0);

    // 2. Admin approves application -> Owner A receives status change; Owner B & Customer do not
    const approveRes = await request(app)
      .post(`/api/admin/pharmacy-applications/${applicationId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'DGDA licence verified' });
    expect(approveRes.status).toBe(200);

    const ownerStatusEvt = await ownerAStream.waitForEvent(
      (e) => e.event === 'pharmacy_application.status_changed'
    );
    expect(ownerStatusEvt.data.data.status).toBe('verified');
    expect(ownerStatusEvt.data.data.applicationId).toBe(applicationId);

    await new Promise((r) => setTimeout(r, 80));
    expect(ownerBStream.events.filter((e) => e.event === 'pharmacy_application.status_changed')).toHaveLength(0);
    expect(customerStream.events.filter((e) => e.event === 'pharmacy_application.status_changed')).toHaveLength(0);
  });

  it('notifies owning verified PHARMACY on reservation creation and owning CUSTOMER on confirm/release without leaking to others', async () => {
    const pharmacyId = new mongoose.Types.ObjectId().toString();
    const otherPharmacyId = new mongoose.Types.ObjectId().toString();
    const medicineId = new mongoose.Types.ObjectId().toString();
    const reservationId = new mongoose.Types.ObjectId().toString();

    await seedPharmacy({
      _id: pharmacyId,
      ownerId: 'owner_rt_a',
      name: 'Beacon Synthetic Pharmacy',
      status: 'verified',
    });
    await seedPharmacy({
      _id: otherPharmacyId,
      ownerId: 'owner_rt_b',
      name: 'Other Synthetic Pharmacy',
      status: 'verified',
    });

    const ownerAStream = await trackClient(ownerAToken);
    const ownerBStream = await trackClient(ownerBToken);
    const customerAStream = await trackClient(customerAToken);
    const customerBStream = await trackClient(customerBToken);

    const mockReservationDoc: any = {
      _id: reservationId,
      pharmacyId,
      medicineId,
      customerId: 'cust_rt_a',
      customerName: 'Synthetic Customer A',
      pickupCode: '4821',
      quantity: 2,
      status: 'active',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      createdAt: new Date(),
      save: jest.fn().mockImplementation(async function (this: any) {
        return this;
      }),
    };

    const pharmFindOneSpy = jest.spyOn(Pharmacy, 'findOne').mockResolvedValue({
      _id: pharmacyId,
      ownerId: 'owner_rt_a',
      name: 'Beacon Synthetic Pharmacy',
      status: 'verified',
      verificationStatus: 'Verified',
    } as any);
    jest.spyOn(Medicine, 'findOne').mockResolvedValue({
      _id: medicineId,
      brandName: 'Napa Extra',
      active: true,
    } as any);
    jest.spyOn(Reservation, 'countDocuments').mockResolvedValue(0);
    jest.spyOn(Stock, 'findOne').mockResolvedValue({
      pharmacyId,
      medicineId,
      stockStatus: 'available',
      quantity: 12,
    } as any);
    jest.spyOn(Reservation.prototype, 'save').mockImplementation(function (this: any) {
      this._id = reservationId;
      return Promise.resolve(this);
    });

    // 1. Customer A places reservation at Pharmacy A
    const createRes = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${customerAToken}`)
      .send({
        pharmacyId,
        medicineId,
        quantity: 2,
        customerName: 'Synthetic Customer A',
        customerPhone: '+8801700001111',
      });
    expect(createRes.status).toBe(201);

    const ownerCreatedEvt = await ownerAStream.waitForEvent(
      (e) => e.event === 'reservation.created'
    );
    expect(ownerCreatedEvt.data.resourceId).toBe(reservationId);
    expect(ownerCreatedEvt.data.data.pharmacyId).toBe(pharmacyId);
    // Private customerPhone and pickupCode must NOT be exposed in SSE envelope
    expect(ownerCreatedEvt.data.data.customerPhone).toBeUndefined();
    expect(ownerCreatedEvt.data.data.pickupCode).toBeUndefined();

    // Other pharmacy and other customer must NOT receive reservation.created
    await new Promise((r) => setTimeout(r, 80));
    expect(ownerBStream.events.filter((e) => e.event === 'reservation.created')).toHaveLength(0);
    expect(customerBStream.events.filter((e) => e.event === 'reservation.created')).toHaveLength(0);

    // 2. Owner A confirms reservation -> Customer A receives confirmed update
    pharmFindOneSpy.mockResolvedValue(null as any);
    jest.spyOn(Reservation, 'findOne').mockResolvedValue(mockReservationDoc);
    jest.spyOn(Reservation, 'findById').mockReturnValue({
      populate: jest.fn().mockReturnValue({
        populate: jest.fn().mockReturnValue({
          lean: jest.fn().mockImplementation(async () => ({ ...mockReservationDoc })),
        }),
      }),
    } as any);

    const confirmRes = await request(app)
      .post(`/api/owner/reservations/${reservationId}/confirm`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(confirmRes.status).toBe(200);

    const custConfirmedEvt = await customerAStream.waitForEvent(
      (e) => e.event === 'reservation.updated' && e.data?.data?.status === 'confirmed'
    );
    expect(custConfirmedEvt.data.resourceId).toBe(reservationId);

    // 3. Owner A releases reservation with reason -> Customer A receives cancelled update
    const releaseRes = await request(app)
      .post(`/api/owner/reservations/${reservationId}/release`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ reason: 'Stock expired before pickup' });
    expect(releaseRes.status).toBe(200);

    const custCancelledEvt = await customerAStream.waitForEvent(
      (e) => e.event === 'reservation.updated' && e.data?.data?.status === 'cancelled'
    );
    expect(custCancelledEvt.data.data.reason).toBe('Stock expired before pickup');

    await new Promise((r) => setTimeout(r, 80));
    expect(customerBStream.events.filter((e) => e.event === 'reservation.updated')).toHaveLength(0);
    expect(ownerBStream.events.filter((e) => e.event === 'reservation.updated')).toHaveLength(0);
  });

  it('emits ZERO success events on failed saves or idempotent retries, and respects verified-only inventory visibility', async () => {
    const pharmacyId = 'pharm_rt_fail_1';
    const medicineId = 'med_rt_fail_1';
    await seedPharmacy({
      _id: pharmacyId,
      ownerId: 'owner_rt_a',
      name: 'FailCheck Pharmacy',
      status: 'verified',
    });
    await seedMedicine({
      id: medicineId,
      name: 'Seclo',
      genericName: 'Omeprazole',
      form: 'Capsule',
      strength: '20 mg',
      active: true,
    });
    await seedStockItem({
      stockId: 'stk_rt_fail_1',
      pharmacyId,
      medicineId,
      status: 'available',
      quantity: 5,
    });

    const adminStream = await trackClient(adminToken);
    const ownerStream = await trackClient(ownerAToken);
    const customerStream = await trackClient(customerAToken);

    // 1. Invalid pharmacy application fails 422 -> emits zero events
    const badAppRes = await request(app)
      .post('/api/owner/pharmacy-applications')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: 'Ab' });
    expect(badAppRes.status).toBe(422);

    // 2. Invalid stock quantity fails 422 -> emits zero events
    const badStockRes = await request(app)
      .patch('/api/owner/inventory/stk_rt_fail_1')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ quantity: -5 });
    expect(badStockRes.status).toBe(422);

    // 3. Invalid reservation fails 400 -> emits zero events
    const badResvRes = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${customerAToken}`)
      .send({ pharmacyId, medicineId, quantity: 0 });
    expect(badResvRes.status).toBe(400);

    await new Promise((r) => setTimeout(r, 80));
    expect(adminStream.events.filter((e) => e.event !== 'connected')).toHaveLength(0);
    expect(ownerStream.events.filter((e) => e.event !== 'connected')).toHaveLength(0);
    expect(customerStream.events.filter((e) => e.event !== 'connected')).toHaveLength(0);

    // 4. Valid inventory update with Idempotency-Key emits exactly ONCE even when retried
    const firstPatch = await request(app)
      .patch('/api/owner/inventory/stk_rt_fail_1')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('Idempotency-Key', 'idem_rt_stock_1')
      .send({ status: 'low', quantity: 2 });
    expect(firstPatch.status).toBe(200);

    await ownerStream.waitForEvent((e) => e.event === 'inventory.updated');
    await customerStream.waitForEvent((e) => e.event === 'inventory.updated');

    const retryPatch = await request(app)
      .patch('/api/owner/inventory/stk_rt_fail_1')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('Idempotency-Key', 'idem_rt_stock_1')
      .send({ status: 'low', quantity: 2 });
    expect(retryPatch.status).toBe(200);

    await new Promise((r) => setTimeout(r, 80));
    expect(ownerStream.events.filter((e) => e.event === 'inventory.updated')).toHaveLength(1);
    expect(customerStream.events.filter((e) => e.event === 'inventory.updated')).toHaveLength(1);
  });

  it('replays missed authorized events on reconnect via Last-Event-ID without leaking unauthorized events', async () => {
    const firstClient = await trackClient(ownerAToken);
    const connectedEvt = firstClient.events.find((e) => e.event === 'connected');
    expect(connectedEvt).toBeDefined();

    // Publish one event while connected so we have a known Last-Event-ID
    const evt1 = publishRealtimeEvent({
      event: 'pharmacy_application.status_changed',
      resourceId: 'app_replay_1',
      resourceType: 'pharmacy_application',
      data: { applicationId: 'app_replay_1', status: 'pending', pharmacyName: 'Replay Pharmacy' },
      target: { userIds: ['owner_rt_a'], roles: ['ADMIN'] },
    });

    await firstClient.waitForEvent((e) => e.id === evt1.id);
    firstClient.close();

    // While owner A is offline, publish:
    // (a) an event belonging to owner B (must NOT be replayed to owner A)
    publishRealtimeEvent({
      event: 'pharmacy_application.status_changed',
      resourceId: 'app_replay_b',
      resourceType: 'pharmacy_application',
      data: { applicationId: 'app_replay_b', status: 'verified', pharmacyName: 'Other Pharmacy' },
      target: { userIds: ['owner_rt_b'], roles: ['ADMIN'] },
    });
    // (b) an event belonging to owner A (MUST be replayed to owner A)
    const evtMissedA = publishRealtimeEvent({
      event: 'pharmacy_application.status_changed',
      resourceId: 'app_replay_1',
      resourceType: 'pharmacy_application',
      data: { applicationId: 'app_replay_1', status: 'verified', pharmacyName: 'Replay Pharmacy' },
      target: { userIds: ['owner_rt_a'], roles: ['ADMIN'] },
    });

    const reconnectedClient = await trackClient(ownerAToken, { lastEventId: evt1.id });
    const replayed = await reconnectedClient.waitForEvent((e) => e.id === evtMissedA.id);
    expect(replayed.data.data.status).toBe('verified');
    expect(
      reconnectedClient.events.filter((e) => e.data?.resourceId === 'app_replay_b')
    ).toHaveLength(0);

    // Also verify unverified pharmacy events never reach customers
    const unverifiedEnv = {
      id: 'evt_unverified_1',
      event: 'inventory.updated' as const,
      topic: 'inventory' as const,
      resourceId: 'stk_u1',
      resourceType: 'inventory' as const,
      timestamp: new Date().toISOString(),
      data: { pharmacyId: 'pharm_unverified', status: 'available' },
    };
    expect(
      canClientReceiveEvent(
        {
          userId: 'cust_rt_a',
          role: 'CUSTOMER',
          pharmacyId: null,
          scopedPharmacyId: null,
          topics: new Set(['inventory', 'reservations']),
        },
        unverifiedEnv,
        {
          userIds: ['owner_rt_a'],
          pharmacyIds: ['pharm_unverified'],
          publicVerifiedCustomerSignal: false,
        }
      )
    ).toBe(false);
  });

  it('supports public guest stream for verified non-PII signals while blocking private topics and PII events', async () => {
    // Public stream rejects private topics or scoped user/pharmacy queries
    const privTopic = await request(app).get('/api/realtime/public-stream?topics=reservations');
    expect(privTopic.status).toBe(403);

    const scopedUser = await request(app).get('/api/realtime/public-stream?userId=cust_rt_a');
    expect(scopedUser.status).toBe(403);

    const guestStream = await trackClient(null, { path: '/api/realtime/public-stream' });

    // Private event must NOT reach guest stream
    publishRealtimeEvent({
      event: 'reservation.created',
      resourceId: 'res_priv_1',
      resourceType: 'reservation',
      data: { reservationId: 'res_priv_1', pharmacyId: 'p1', medicineName: 'Napa' },
      target: { roles: ['ADMIN'], userIds: ['cust_rt_a'], pharmacyIds: ['p1'] },
    });

    // Public non-PII verified signal MUST reach guest stream
    const pubEvt = publishRealtimeEvent({
      event: 'medicine.updated',
      resourceId: 'med_pub_1',
      resourceType: 'medicine',
      data: { medicineId: 'med_pub_1', medicineName: 'Napa 500 mg', active: true },
      target: { roles: ['ADMIN', 'PHARMACY'], publicVerifiedCustomerSignal: true },
    });

    const receivedPub = await guestStream.waitForEvent((e) => e.id === pubEvt.id);
    expect(receivedPub.data.data.medicineName).toBe('Napa 500 mg');
    await new Promise((r) => setTimeout(r, 80));
    expect(guestStream.events.filter((e) => e.event === 'reservation.created')).toHaveLength(0);
  });

  it('publishes realtime events across catalogue, thresholds, audit logs, privacy requests, and reviews', async () => {
    const pharmacyId = 'pharm_rt_full_1';
    await seedPharmacy({
      _id: pharmacyId,
      ownerId: 'owner_rt_a',
      name: 'Full Realtime Pharmacy',
      status: 'verified',
    });

    const adminStream = await trackClient(adminToken);
    const ownerStream = await trackClient(ownerAToken);
    const customerStream = await trackClient(customerAToken);
    const guestStream = await trackClient(null, { path: '/api/realtime/public-stream' });

    // 1. Admin creates a medicine -> Admin, Owner, Customer, Guest get medicine.updated; Admin gets audit.created
    const medRes = await request(app)
      .post('/api/admin/medicines')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Ace Plus',
        genericName: 'Paracetamol + Caffeine',
        form: 'Tablet',
        strength: '500 mg',
        active: true,
      });
    expect(medRes.status).toBe(201);

    await adminStream.waitForEvent((e) => e.event === 'medicine.updated');
    await adminStream.waitForEvent((e) => e.event === 'audit.created');
    await ownerStream.waitForEvent((e) => e.event === 'medicine.updated');
    await customerStream.waitForEvent((e) => e.event === 'medicine.updated');
    await guestStream.waitForEvent((e) => e.event === 'medicine.updated');

    // 2. Admin updates thresholds -> Admin, Owner, Customer, Guest get settings.updated
    const threshRes = await request(app)
      .patch('/api/admin/settings/quality-thresholds')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ staleThresholdHours: 18, unverifiedReportThreshold: 4, alertRadiusKm: 10, reservationHoldHours: 3 });
    expect(threshRes.status).toBe(200);

    await ownerStream.waitForEvent((e) => e.event === 'settings.updated');
    await customerStream.waitForEvent((e) => e.event === 'settings.updated');

    // 3. Customer submits privacy request -> Admin gets privacy_request.created; Admin reviews -> Customer gets privacy_request.updated
    const privCreateRes = await request(app)
      .post('/api/v1/users/me/privacy-requests')
      .set('Authorization', `Bearer ${customerAToken}`)
      .send({ requestType: 'data_export', notes: 'Need copy' });
    expect(privCreateRes.status).toBe(201);
    const privId = privCreateRes.body.data.id;

    const adminPrivEvt = await adminStream.waitForEvent((e) => e.event === 'privacy_request.created');
    expect(adminPrivEvt.data.data.requesterEmail).toBeUndefined();

    // Owner and guest must NOT see audit.created or privacy_request.created
    await new Promise((r) => setTimeout(r, 80));
    expect(ownerStream.events.filter((e) => e.event === 'audit.created')).toHaveLength(0);
    expect(ownerStream.events.filter((e) => e.event === 'privacy_request.created')).toHaveLength(0);
    expect(guestStream.events.filter((e) => e.event === 'audit.created')).toHaveLength(0);
    expect(guestStream.events.filter((e) => e.event === 'privacy_request.created')).toHaveLength(0);

    // 4. Customer posts a review -> Owner, Customer, Guest get review.updated
    const revRes = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${customerAToken}`)
      .send({ pharmacyId, rating: 5, comment: 'Fast pickup service' });
    expect(revRes.status).toBe(201);

    await ownerStream.waitForEvent((e) => e.event === 'review.updated');
    await guestStream.waitForEvent((e) => e.event === 'review.updated');
    expect(privId).toBeTruthy();
  });
});
