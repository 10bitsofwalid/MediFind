// backend/tests/dev3ReportsAuditSettings.test.ts
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/server';
import { getJwtSecret } from '../src/config/env';
import { clearInMemoryAuditLogs } from '../src/services/auditService';
import { discrepancyReportService } from '../src/services/discrepancyReportService';
import { resetSystemSettingsStore } from '../src/services/systemSettingService';

describe('Developer 3 — Phase 4: Trust, Reports, Audit & Settings', () => {
  const secret = getJwtSecret();

  function signToken(payload: Record<string, unknown>): string {
    return jwt.sign(payload, secret, { expiresIn: '1h' });
  }

  const adminToken = signToken({
    userId: 'admin-trust-1',
    role: 'ADMIN',
    email: 'admin@medifind.test',
    name: 'Trust Admin',
  });

  const customerToken = signToken({
    userId: 'cust-1',
    role: 'CUSTOMER',
    email: 'customer@medifind.test',
  });

  beforeEach(() => {
    clearInMemoryAuditLogs();
    discrepancyReportService.clearInMemoryReports();
    resetSystemSettingsStore();
  });

  it('denies non-admin access to reports, audit, and settings endpoints with 403', async () => {
    const r1 = await request(app)
      .get('/api/admin/reports')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(r1.status).toBe(403);

    const r2 = await request(app)
      .get('/api/admin/audit')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(r2.status).toBe(403);

    const r3 = await request(app)
      .patch('/api/admin/settings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ staleThresholdHours: 12 });
    expect(r3.status).toBe(403);
  });

  it('retrieves and resolves availability reports while preserving evidence and recording AuditLog', async () => {
    discrepancyReportService.seedInMemoryReport({
      id: 'rep-test-1',
      customerId: 'cust-99',
      pharmacyId: 'ph-99',
      pharmacyName: 'Central Meds',
      medicineId: 'med-99',
      medicineName: 'Paracetamol 500 mg',
      issueType: 'out_of_stock',
      reportedStatus: 'out',
      notes: 'Shelf was completely empty at 11:00 AM',
      status: 'pending_review',
      createdAt: new Date().toISOString(),
    });

    const listRes = await request(app)
      .get('/api/admin/reports?status=pending_review')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].notes).toBe('Shelf was completely empty at 11:00 AM');

    const resolveRes = await request(app)
      .patch('/api/admin/reports/rep-test-1/resolve')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: 'resolved',
        outcome: 'Pharmacy notified and stock updated to Out of Stock',
        reason: 'Confirmed stock discrepancy via phone check',
      });

    expect(resolveRes.status).toBe(200);
    const resolved = resolveRes.body.data;
    expect(resolved.status).toBe('resolved');
    expect(resolved.resolvedBy).toBe('Trust Admin');
    expect(resolved.resolvedAt).toBeTruthy();
    // Evidence preserved
    expect(resolved.notes).toBe('Shelf was completely empty at 11:00 AM');
    expect(resolved.reportedStatus).toBe('out');
    expect(resolved.issueType).toBe('out_of_stock');

    // Audit log recorded
    const auditRes = await request(app)
      .get('/api/admin/audit?action=RESOLVE_REPORT')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data).toHaveLength(1);
    expect(auditRes.body.data[0].actor).toBe('Trust Admin');
    expect(auditRes.body.data[0].reason).toBe('Confirmed stock discrepancy via phone check');
  });

  it('retrieves and updates all 4 platform settings and rejects invalid values', async () => {
    const getRes = await request(app)
      .get('/api/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.staleThresholdHours).toBe(24);
    expect(getRes.body.data.unverifiedReportThreshold).toBe(3);
    expect(getRes.body.data.alertRadiusKm).toBe(5);
    expect(getRes.body.data.reservationHoldHours).toBe(2);

    const invalidRes = await request(app)
      .patch('/api/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        staleThresholdHours: 500, // > 168 max
        reservationHoldHours: 0,  // < 1 min
      });
    expect(invalidRes.status).toBe(422);
    expect(invalidRes.body.error.code).toBe('VALIDATION_ERROR');

    const updateRes = await request(app)
      .patch('/api/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        staleThresholdHours: 12,
        unverifiedReportThreshold: 5,
        alertRadiusKm: 10,
        reservationHoldHours: 3,
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.staleThresholdHours).toBe(12);
    expect(updateRes.body.data.unverifiedReportThreshold).toBe(5);
    expect(updateRes.body.data.alertRadiusKm).toBe(10);
    expect(updateRes.body.data.reservationHoldHours).toBe(3);
    expect(updateRes.body.data.updatedBy).toBe('Trust Admin');

    // Also accessible via frontend's /quality-thresholds and /audit-logs aliases
    const aliasRes = await request(app)
      .get('/api/admin/settings/quality-thresholds')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(aliasRes.status).toBe(200);
    expect(aliasRes.body.data.staleThresholdHours).toBe(12);

    const auditAliasRes = await request(app)
      .get('/api/admin/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditAliasRes.status).toBe(200);
    expect(auditAliasRes.body.data.some((a: any) => a.action === 'UPDATE_THRESHOLDS')).toBe(true);
  });
});
