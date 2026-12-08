// backend/tests/dev3PharmacyVerificationAndAudit.test.ts
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/server';
import { getJwtSecret } from '../src/config/env';
import {
  submitApplication,
  clearInMemoryStore as clearApplications,
} from '../src/services/pharmacyApplicationService';
import {
  findPharmacyById,
  clearInMemoryPharmacyStore,
} from '../src/services/pharmacyService';
import {
  listAuditEvents,
  clearInMemoryAuditLogs,
} from '../src/services/auditService';
import { AuditLog } from '../src/models/AuditLog';

describe('Developer 3 — Phase 2: Pharmacy Verification & Append-Only AuditLog', () => {
  const secret = getJwtSecret();

  function signToken(payload: Record<string, unknown>): string {
    return jwt.sign(payload, secret, { expiresIn: '1h' });
  }

  const adminToken = signToken({
    userId: 'admin-verifier-1',
    role: 'ADMIN',
    email: 'admin@medifind.test',
    name: 'Dr. Admin',
  });

  const customerToken = signToken({
    userId: 'cust-1',
    role: 'CUSTOMER',
    email: 'customer@medifind.test',
  });

  beforeEach(() => {
    clearApplications();
    clearInMemoryPharmacyStore();
    clearInMemoryAuditLogs();
  });

  async function seedPendingApp(ownerId: string, licenseNo: string, name: string) {
    return await submitApplication(ownerId, {
      name,
      ownerName: 'Owner Name',
      phone: '+8801711112222',
      email: `${ownerId}@pharmacy.test`,
      streetAddress: 'Road 10, Dhanmondi',
      city: 'Dhaka',
      area: 'Dhanmondi',
      postalCode: '1209',
      licenseNo,
      issuingAuthority: 'DGDA',
      licenseExpiryDate: '2028-12-31',
      latitude: 23.7465,
      longitude: 90.376,
      openingHours: '09:00 - 22:00',
    });
  }

  it('denies non-admin access to verification endpoints with 403', async () => {
    const res = await request(app)
      .get('/api/admin/pharmacy-applications')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');

    const patchRes = await request(app)
      .patch('/api/admin/pharmacies/app-123/status')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ status: 'verified' });
    expect(patchRes.status).toBe(403);
  });

  it('lists pharmacy applications with filtering and pagination for ADMIN', async () => {
    await seedPendingApp('owner-1', 'DGDA-1001', 'Alpha Pharmacy');
    await seedPendingApp('owner-2', 'DGDA-1002', 'Beta Pharmacy');

    const res = await request(app)
      .get('/api/admin/pharmacy-applications?status=pending&page=1&limit=1')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.pagination).toEqual({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2,
    });
  });

  it('requires a mandatory reason for rejection and suspension', async () => {
    const created = await seedPendingApp('owner-3', 'DGDA-1003', 'Gamma Pharmacy');
    const appId = String(created._id);

    const rejectNoReason = await request(app)
      .post(`/api/admin/pharmacy-applications/${appId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(rejectNoReason.status).toBe(422);
    expect(rejectNoReason.body.error.code).toBe('VALIDATION_ERROR');

    const suspendNoReason = await request(app)
      .patch(`/api/admin/pharmacies/${appId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'suspended', reason: '   ' });
    expect(suspendNoReason.status).toBe(422);
    expect(suspendNoReason.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('approves pharmacy, persists verifiedBy/verifiedAt, syncs Pharmacy, and records AuditLog', async () => {
    const created = await seedPendingApp('owner-4', 'DGDA-1004', 'BrightCare Pharmacy');
    const appId = String(created._id);

    const approveRes = await request(app)
      .post(`/api/admin/pharmacy-applications/${appId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'DGDA licence verified' });

    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.status).toBe('verified');

    const pharmacyId = String(created.pharmacyId || created._id);
    const syncedPharmacy = await findPharmacyById(pharmacyId);
    expect(syncedPharmacy).toBeTruthy();
    expect(syncedPharmacy.status).toBe('verified');
    expect(syncedPharmacy.verifiedBy).toBe('admin-verifier-1');
    expect(syncedPharmacy.verifiedAt).toBeTruthy();

    const audit = await listAuditEvents();
    expect(audit.items).toHaveLength(1);
    expect(audit.items[0].action).toBe('VERIFY_PHARMACY');
    expect(audit.items[0].actor).toBe('Dr. Admin');
    expect(audit.items[0].target).toBe('BrightCare Pharmacy');
    expect(audit.items[0].reason).toBe('DGDA licence verified');
  });

  it('supports suspend and reactivate via PATCH /status and syncs Pharmacy status', async () => {
    const created = await seedPendingApp('owner-5', 'DGDA-1005', 'Delta Pharmacy');
    const appId = String(created._id);
    const pharmacyId = String(created.pharmacyId || created._id);

    await request(app)
      .patch(`/api/admin/pharmacies/${appId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'verified' })
      .expect(200);

    const suspendRes = await request(app)
      .patch(`/api/admin/pharmacies/${appId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'suspended', reason: 'Repeated stock discrepancy complaints' });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.status).toBe('suspended');

    const afterSuspend = await findPharmacyById(pharmacyId);
    expect(afterSuspend.status).toBe('suspended');

    const reactivateRes = await request(app)
      .post(`/api/admin/pharmacies/${appId}/reactivate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Compliance check passed' });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.data.status).toBe('verified');

    const afterReactivate = await findPharmacyById(pharmacyId);
    expect(afterReactivate.status).toBe('verified');

    const audit = await listAuditEvents();
    expect(audit.items.map((a) => a.action)).toEqual([
      'VERIFY_PHARMACY',
      'SUSPEND_PHARMACY',
      'VERIFY_PHARMACY',
    ]);
  });

  it('enforces append-only immutability on AuditLog Mongoose model', async () => {
    await expect(AuditLog.deleteMany({})).rejects.toThrow(/append-only/i);
    await expect(AuditLog.updateMany({}, { $set: { reason: 'tampered' } })).rejects.toThrow(/append-only/i);
  });
});
