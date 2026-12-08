// backend/tests/dev3PlatformFoundation.test.ts
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/server';
import { getJwtSecret } from '../src/config/env';
import { assertUserCanAuthenticate } from '../src/utils/accountSecurity';

describe('Developer 3 — Phase 1: Platform Foundation & Security Guards', () => {
  const secret = getJwtSecret();

  function signToken(payload: Record<string, unknown>, expiresIn: string = '1h'): string {
    return jwt.sign(payload, secret, { expiresIn: expiresIn as jwt.SignOptions['expiresIn'] });
  }

  it('GET /health and GET /api/health return 200 with UTC ISO timestamp and X-Request-Id', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(['ok', 'degraded']).toContain(res.body.status);
    expect(typeof res.body.timestamp).toBe('string');
    expect(Number.isNaN(Date.parse(res.body.timestamp))).toBe(false);

    const apiRes = await request(app).get('/api/health');
    expect(apiRes.status).toBe(200);
    expect(apiRes.headers['x-request-id']).toBeTruthy();
  });

  it('GET /ready and GET /api/ready return readiness payload without leaking secrets', async () => {
    const res = await request(app).get('/api/ready');
    expect([200, 503]).toContain(res.status);
    expect(res.body).toHaveProperty('status');
    expect(JSON.stringify(res.body)).not.toContain(secret);
    expect(JSON.stringify(res.body)).not.toContain('mongodb://');
  });

  it('rejects missing JWT on protected /api/admin/* routes with 401 standard error envelope', async () => {
    const res = await request(app).get('/api/admin/pharmacy-applications');
    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error');
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects invalid or tampered JWT on /api/admin/* with 401', async () => {
    const res = await request(app)
      .get('/api/admin/pharmacy-applications')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects non-admin roles (CUSTOMER, PHARMACY) on /api/admin/* with 403 FORBIDDEN', async () => {
    const customerToken = signToken({ userId: 'cust-1', role: 'CUSTOMER', email: 'c@example.com' });
    const pharmacyToken = signToken({ userId: 'pharm-1', role: 'PHARMACY', email: 'p@example.com' });

    const custRes = await request(app)
      .get('/api/admin/pharmacy-applications')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(custRes.status).toBe(403);
    expect(custRes.body.error.code).toBe('FORBIDDEN');

    const pharmRes = await request(app)
      .get('/api/admin/settings/quality-thresholds')
      .set('Authorization', `Bearer ${pharmacyToken}`);
    expect(pharmRes.status).toBe(403);
    expect(pharmRes.body.error.code).toBe('FORBIDDEN');
  });

  it('allows ADMIN role on /api/admin/* endpoints', async () => {
    const adminToken = signToken({ userId: 'admin-1', role: 'ADMIN', email: 'admin@example.com' });

    const res = await request(app)
      .get('/api/admin/settings/quality-thresholds')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('staleThresholdHours');
  });

  it('rejects blocked, suspended, and disabled accounts via accountSecurity guard', () => {
    expect(() =>
      assertUserCanAuthenticate({ email: 'blocked@example.com', status: 'blocked' })
    ).toThrow(/suspended/i);

    expect(() =>
      assertUserCanAuthenticate({ email: 'suspended@example.com', status: 'suspended' })
    ).toThrow(/suspended/i);

    expect(() =>
      assertUserCanAuthenticate({ email: 'disabled@example.com', status: 'disabled' })
    ).toThrow(/disabled/i);
  });

  it('never allows public admin registration via POST /api/auth/register', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Fake Admin',
      email: 'fakeadmin@example.com',
      password: 'StrongPassword123!',
      role: 'ADMIN',
    });
    expect(res.status).toBe(403);
    expect(res.body.error).toBeTruthy();
  });
});
