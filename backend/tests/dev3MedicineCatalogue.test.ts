// backend/tests/dev3MedicineCatalogue.test.ts
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/server';
import { getJwtSecret } from '../src/config/env';
import { clearInMemoryAuditLogs, listAuditEvents } from '../src/services/auditService';
import {
  clearInMemoryStockStore,
  findMedicineById,
  searchCatalogue,
  seedStockItem,
} from '../src/services/stockService';

describe('Developer 3 — Phase 3: Medicine Catalogue Management', () => {
  const secret = getJwtSecret();

  function signToken(payload: Record<string, unknown>): string {
    return jwt.sign(payload, secret, { expiresIn: '1h' });
  }

  const adminToken = signToken({
    userId: 'admin-cat-1',
    role: 'ADMIN',
    email: 'admin@medifind.test',
    name: 'Catalogue Admin',
  });

  const pharmacyToken = signToken({
    userId: 'pharm-1',
    role: 'PHARMACY',
    email: 'owner@medifind.test',
  });

  beforeEach(() => {
    clearInMemoryStockStore();
    clearInMemoryAuditLogs();
  });

  it('denies non-admin access to /api/admin/medicines with 403', async () => {
    const res = await request(app)
      .post('/api/admin/medicines')
      .set('Authorization', `Bearer ${pharmacyToken}`)
      .send({
        name: 'Napa Extra',
        genericName: 'Paracetamol + Caffeine',
        form: 'Tablet',
        strength: '500 mg',
      });
    expect(res.status).toBe(403);
  });

  it('rejects invalid medicine data and invalid curated source with 422', async () => {
    const missingFields = await request(app)
      .post('/api/admin/medicines')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'A' });
    expect(missingFields.status).toBe(422);
    expect(missingFields.body.error.code).toBe('VALIDATION_ERROR');

    const badSource = await request(app)
      .post('/api/admin/medicines')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Valid Brand',
        genericName: 'Paracetamol',
        form: 'Tablet',
        strength: '500 mg',
        source: 'untrusted_blog',
      });
    expect(badSource.status).toBe(422);
    expect(badSource.body.error.fields.source).toBeTruthy();
  });

  it('creates, lists, and updates a curated medicine and records AuditLog', async () => {
    const createRes = await request(app)
      .post('/api/admin/medicines')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Napa Extend',
        genericName: 'Paracetamol',
        form: 'Tablet',
        strength: '665 mg',
        manufacturer: 'Beximco Pharmaceuticals',
        source: 'dgda',
        prescriptionRequired: false,
      });

    expect(createRes.status).toBe(201);
    const created = createRes.body.data;
    expect(created.name).toBe('Napa Extend');
    expect(created.source).toBe('dgda');
    expect(created.active).toBe(true);

    const listRes = await request(app)
      .get('/api/admin/medicines?query=Napa%20Extend')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.some((m: any) => m.id === created.id)).toBe(true);

    const patchRes = await request(app)
      .patch(`/api/admin/medicines/${created.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        strength: '665 mg ER',
        description: 'Extended release paracetamol formulation',
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.strength).toBe('665 mg ER');

    const audit = await listAuditEvents();
    expect(audit.items.map((a) => a.action)).toEqual(['UPDATE_MEDICINE', 'CREATE_MEDICINE']);
  });

  it('soft-deactivates medicine, excludes from active catalogue search, and preserves historical references', async () => {
    const createRes = await request(app)
      .post('/api/admin/medicines')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Legacy Antibiotic',
        genericName: 'Cefixime',
        form: 'Capsule',
        strength: '200 mg',
        source: 'admin_curated',
      });
    const medId = createRes.body.data.id;

    // Seed a historical stock reference pointing to this medicine
    await seedStockItem({
      pharmacyId: 'ph-historical-1',
      medicineId: medId,
      status: 'available',
      quantity: 10,
    });

    const deactivateRes = await request(app)
      .patch(`/api/admin/medicines/${medId}/deactivate`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.body.data.active).toBe(false);

    // Record still exists in database/store for historical stock & reservation integrity
    const preserved = await findMedicineById(medId);
    expect(preserved).toBeTruthy();
    expect(preserved?.active).toBe(false);

    // Excluded from active catalogue search
    const activeSearch = await searchCatalogue('Legacy Antibiotic');
    expect(activeSearch.some((m) => m.id === medId)).toBe(false);

    // Reactivate via POST /activate
    const activateRes = await request(app)
      .post(`/api/admin/medicines/${medId}/activate`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(activateRes.status).toBe(200);
    expect(activateRes.body.data.active).toBe(true);
  });
});
