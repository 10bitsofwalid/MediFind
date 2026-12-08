// backend/tests/interconnectedWorkflows.test.ts
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/server';
import vercelHandler from '../src/vercel';
import { getJwtSecret } from '../src/config/env';
import { clearInMemoryAuditLogs } from '../src/services/auditService';
import { clearInMemoryPharmacyStore, seedPharmacy } from '../src/services/pharmacyService';
import { clearInMemoryStockStore, seedStockItem, updateOwnerInventoryItem, findStockRecord } from '../src/services/stockService';
import { discrepancyReportService } from '../src/services/discrepancyReportService';
import { clearInMemoryPrivacyRequests } from '../src/services/privacyRequestService';
import { resetSystemSettingsStore, setQualityThresholds } from '../src/services/systemSettingService';
import { clearInMemoryReservations, reservationService } from '../src/services/reservationService';
import { clearInMemorySubscriptions, alertSubscriptionService } from '../src/services/alertSubscriptionService';
import { Pharmacy } from '../src/models/Pharmacy';
import { Medicine } from '../src/models/Medicine';
import { Stock } from '../src/models/Stock';
import { Reservation } from '../src/models/Reservation';

describe('Interconnected User & Feature Workflows + Vercel Entrypoint', () => {
  const secret = getJwtSecret();
  const sign = (payload: Record<string, unknown>) => jwt.sign(payload, secret, { expiresIn: '1h' });

  const adminToken = sign({ userId: 'admin-conn-1', role: 'ADMIN', name: 'Platform Admin', email: 'admin@medifind.test' });
  const ownerToken = sign({ userId: 'owner-conn-1', role: 'PHARMACY', name: 'Owner One', email: 'owner@medifind.test' });
  const customerToken = sign({ userId: 'cust-conn-1', role: 'CUSTOMER', name: 'Customer One', email: 'cust@medifind.test' });

  beforeEach(() => {
    jest.restoreAllMocks();
    clearInMemoryAuditLogs();
    clearInMemoryPharmacyStore();
    clearInMemoryStockStore();
    clearInMemoryPrivacyRequests();
    clearInMemoryReservations();
    clearInMemorySubscriptions();
    discrepancyReportService.clearInMemoryReports();
    resetSystemSettingsStore();
  });

  it('connects Customer discrepancy report -> Owner queue -> Admin resolution -> Customer history & stock restore', async () => {
    await seedPharmacy({
      _id: 'pharm-conn-1',
      ownerId: 'owner-conn-1',
      name: 'Unity Care Pharmacy',
      status: 'verified',
    });
    await seedStockItem({
      stockId: 'stk-conn-1',
      pharmacyId: 'pharm-conn-1',
      medicineId: 'med_001',
      status: 'available',
      quantity: 10,
    });
    await setQualityThresholds({ staleThresholdHours: 24, unverifiedReportThreshold: 1 });

    // 1. Customer submits report via /api/v1/stock-reports
    const repRes = await request(app)
      .post('/api/v1/stock-reports')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        pharmacyId: 'pharm-conn-1',
        pharmacyName: 'Unity Care Pharmacy',
        medicineId: 'med_001',
        medicineName: 'Napa Extra 500 mg tablet',
        issueType: 'out_of_stock',
        reportedStatus: 'out',
        notes: 'Shelf empty when I visited',
      });
    expect(repRes.status).toBe(201);
    expect(repRes.body.data.flaggedUnverified).toBe(true);
    const reportId = repRes.body.data.id;

    // 2. Owner sees report via /api/owner/stock-reports
    const ownerRes = await request(app)
      .get('/api/owner/stock-reports')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.body.data.some((r: any) => r.id === reportId)).toBe(true);

    // 3. Admin sees the same report via /api/admin/reports
    const adminList = await request(app)
      .get('/api/admin/reports')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminList.status).toBe(200);
    expect(adminList.body.data.some((r: any) => r.id === reportId)).toBe(true);

    // 4. Admin resolves the report confirming pharmacy stock
    const resolveRes = await request(app)
      .post(`/api/admin/reports/${reportId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: 'resolved',
        outcome: 'Pharmacy confirmed & updated stock',
        reason: 'Verified physical count with pharmacist',
      });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.status).toBe('resolved');

    // 5. Stock unverified flag is restored automatically once open reports drop below threshold
    const updatedStock = await findStockRecord('stk-conn-1');
    expect(updatedStock.status).toBe('available');

    // 6. Customer sees Admin's resolution in /api/v1/reports/me
    const myReps = await request(app)
      .get('/api/v1/reports/me')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(myReps.status).toBe(200);
    const mine = myReps.body.data.find((r: any) => r.id === reportId);
    expect(mine).toBeDefined();
    expect(mine.status).toBe('resolved');
    expect(mine.resolutionOutcome).toBe('Pharmacy confirmed & updated stock');
  });

  it('connects Customer Privacy Request -> Admin Review -> Customer status & AuditLog', async () => {
    const createRes = await request(app)
      .post('/api/v1/users/me/privacy-requests')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        requestType: 'data_export',
        notes: 'Please export my reservation history',
      });
    expect(createRes.status).toBe(201);
    const reqId = createRes.body.data.id;

    const adminList = await request(app)
      .get('/api/admin/privacy-requests')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminList.status).toBe(200);
    expect(adminList.body.data).toHaveLength(1);

    const reviewRes = await request(app)
      .patch(`/api/admin/privacy-requests/${reqId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: 'completed',
        reviewNotes: 'Export package generated and verified',
      });
    expect(reviewRes.status).toBe(200);
    expect(reviewRes.body.data.status).toBe('completed');

    const myList = await request(app)
      .get('/api/v1/users/me/privacy-requests')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(myList.status).toBe(200);
    expect(myList.body.data[0].status).toBe('completed');
    expect(myList.body.data[0].reviewNotes).toBe('Export package generated and verified');
  });

  it('uses Admin-configured reservationHoldHours for new customer reservations', async () => {
    await setQualityThresholds({
      staleThresholdHours: 24,
      unverifiedReportThreshold: 3,
      alertRadiusKm: 5,
      reservationHoldHours: 5,
    });

    jest.spyOn(Pharmacy, 'findOne').mockResolvedValue({ _id: '507f1f77bcf86cd799439011', verificationStatus: 'Verified' } as any);
    jest.spyOn(Medicine, 'findOne').mockResolvedValue({ _id: '507f1f77bcf86cd799439012', active: true } as any);
    jest.spyOn(Reservation, 'countDocuments').mockResolvedValue(0);
    jest.spyOn(Stock, 'findOne').mockResolvedValue({
      pharmacyId: '507f1f77bcf86cd799439011',
      medicineId: '507f1f77bcf86cd799439012',
      stockStatus: 'available',
      quantity: 10,
    } as any);
    jest.spyOn(Reservation.prototype, 'save').mockImplementation(function (this: any) {
      this._id = '507f1f77bcf86cd799439013';
      return Promise.resolve(this);
    });

    const before = Date.now();
    const created = await reservationService.createReservation({
      customerId: '507f1f77bcf86cd799439014',
      pharmacyId: '507f1f77bcf86cd799439011',
      medicineId: '507f1f77bcf86cd799439012',
      quantity: 1,
    });

    const diffHours = (new Date(created.expiresAt).getTime() - before) / (60 * 60 * 1000);
    expect(diffHours).toBeGreaterThan(4.9);
    expect(diffHours).toBeLessThan(5.1);
  });

  it('serves admin overview, admin reservations, public thresholds, and Vercel handler health', async () => {
    const overviewRes = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.data).toHaveProperty('verifiedPharmacies');

    const resvRes = await request(app)
      .get('/api/admin/reservations')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(resvRes.status).toBe(200);
    expect(Array.isArray(resvRes.body.data)).toBe(true);

    const thresholdRes = await request(app).get('/api/config/thresholds');
    expect(thresholdRes.status).toBe(200);
    expect(thresholdRes.body.data.reservationHoldHours).toBe(2);

    const vercelHealth = await request(vercelHandler as any).get('/api/health');
    expect(vercelHealth.status).toBe(200);
    expect(vercelHealth.body.checks.process).toBe('ok');
    expect(['ok', 'degraded']).toContain(vercelHealth.body.status);
  });

  it('notifies restock alert subscriptions with pharmacy details when owner updates stock to available', async () => {
    await seedPharmacy({
      _id: 'pharm-alert-1',
      ownerId: 'owner-conn-1',
      name: 'AlertCare Pharmacy',
      status: 'verified',
    });
    await seedStockItem({
      stockId: 'stk-alert-1',
      pharmacyId: 'pharm-alert-1',
      medicineId: 'med_001',
      status: 'out',
      quantity: 0,
    });

    // Simulate dev in-memory subscription + owner restock
    jest.spyOn(alertSubscriptionService, 'notifyMatchingSubscriptionsForRestock');
    await updateOwnerInventoryItem(
      'owner-conn-1',
      { userId: 'owner-conn-1', role: 'PHARMACY', name: 'Owner One' },
      'stk-alert-1',
      { status: 'available', quantity: 12 }
    );

    expect(alertSubscriptionService.notifyMatchingSubscriptionsForRestock).toHaveBeenCalledWith(
      expect.objectContaining({
        medicineId: 'med_001',
        pharmacyId: 'pharm-alert-1',
        pharmacyName: 'AlertCare Pharmacy',
        status: 'available',
      })
    );
  });
});
