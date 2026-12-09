// backend/tests/auth.test.ts
import request from 'supertest';
import { app } from '../src/app';
import serverApp from '../src/server';
import { User } from '../src/models/User';
import bcrypt from 'bcrypt';

describe('Phase 3: Customer Authentication & Session Lifecycle', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('rejects public registration for admin role across case and alias variants with 403', async () => {
    for (const roleVariant of ['admin', 'ADMIN', 'Administrator', 'SUPER_ADMIN']) {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email: `admin.${roleVariant.toLowerCase()}@medifind.com`,
          password: 'Password123!',
          name: 'Hacker Admin',
          role: roleVariant,
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('rejects registration with short password with 400', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'customer@medifind.com',
        password: '123',
        name: 'Customer One',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('successfully registers valid customer and returns JWT', async () => {
    jest.spyOn(User, 'findOne').mockResolvedValue(null as any);
    jest.spyOn(User.prototype, 'save').mockImplementation(function (this: any) {
      this._id = '654321654321654321654321';
      return Promise.resolve(this);
    });

    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'patient@example.com',
        password: 'SecurePassword123!',
        name: 'Sarah Connor',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeDefined();
    expect(res.body.data.user.role).toBe('customer');
    expect(res.body.data.user.email).toBe('patient@example.com');
  });

  it('rejects login for blocked user with 403', async () => {
    const mockBlockedUser = {
      _id: '654321654321654321654321',
      email: 'blocked@example.com',
      passwordHash: await bcrypt.hash('password123', 10),
      status: 'blocked',
      role: 'customer',
    };
    jest.spyOn(User, 'findOne').mockResolvedValue(mockBlockedUser as any);

    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: 'blocked@example.com',
        password: 'password123',
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_BLOCKED');
  });

  it('rejects login with wrong password with 401', async () => {
    const mockUser = {
      _id: '654321654321654321654321',
      email: 'valid@example.com',
      passwordHash: await bcrypt.hash('correctPassword', 10),
      status: 'active',
      role: 'customer',
    };
    jest.spyOn(User, 'findOne').mockResolvedValue(mockUser as any);

    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: 'valid@example.com',
        password: 'wrongPassword',
      });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('POST /auth/logout returns 200 with success confirmation', async () => {
    const res = await request(app).post('/api/v1/auth/logout');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('rejects /api/v1/auth/register with 1-char name, invalid email, or non-string payload with 400 (not 500)', async () => {
    const shortNameRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'valid@example.com', password: 'Password123!', name: 'A' });
    expect(shortNameRes.status).toBe(400);
    expect(shortNameRes.body.error.code).toBe('VALIDATION_ERROR');

    const badEmailRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'not-an-email', password: 'Password123!', name: 'Valid Name' });
    expect(badEmailRes.status).toBe(400);
    expect(badEmailRes.body.error.code).toBe('VALIDATION_ERROR');

    const nosqlPayloadRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: { $ne: null }, password: 'Password123!', name: 'Valid Name' });
    expect(nosqlPayloadRes.status).toBe(400);
    expect(nosqlPayloadRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects /api/v1/auth/login with non-string payload with 400 (not 500)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: { $ne: null }, password: 'Password123!' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('unified /api/auth/register validates 2-char name and non-string role, allows CUSTOMER/PHARMACY, and blocks ADMIN', async () => {
    const shortNameRes = await request(serverApp)
      .post('/api/auth/register')
      .send({ email: 'short@example.com', password: 'Password123!', name: 'A', role: 'CUSTOMER' });
    expect(shortNameRes.status).toBe(422);
    expect(shortNameRes.body.error.code).toBe('VALIDATION_ERROR');

    const badRoleRes = await request(serverApp)
      .post('/api/auth/register')
      .send({ email: 'badrole@example.com', password: 'Password123!', name: 'Valid User', role: ['ADMIN'] });
    expect(badRoleRes.status).toBe(422);
    expect(badRoleRes.body.error.code).toBe('VALIDATION_ERROR');

    const adminRes = await request(serverApp)
      .post('/api/auth/register')
      .send({ email: 'adm@example.com', password: 'Password123!', name: 'Admin Try', role: 'ADMIN' });
    expect(adminRes.status).toBe(403);
    expect(adminRes.body.error.code).toBe('FORBIDDEN_ROLE');

    const custReg = await request(serverApp)
      .post('/api/auth/register')
      .send({ email: 'cust.unified@example.com', password: 'Password123!', name: 'Customer Unified', role: 'CUSTOMER' });
    expect(custReg.status).toBe(201);
    expect(custReg.body.user.role).toBe('CUSTOMER');
    expect(custReg.body.token).toBeTruthy();

    const pharmReg = await request(serverApp)
      .post('/api/auth/register')
      .send({ email: 'pharm.unified@example.com', password: 'Password123!', name: 'Pharmacy Unified', role: 'PHARMACY' });
    expect(pharmReg.status).toBe(201);
    expect(pharmReg.body.user.role).toBe('PHARMACY');
    expect(pharmReg.body.token).toBeTruthy();

    const custLogin = await request(serverApp)
      .post('/api/auth/login')
      .send({ email: 'cust.unified@example.com', password: 'Password123!' });
    expect(custLogin.status).toBe(200);
    expect(custLogin.body.user.role).toBe('CUSTOMER');

    const pharmLogin = await request(serverApp)
      .post('/api/auth/login')
      .send({ email: 'pharm.unified@example.com', password: 'Password123!' });
    expect(pharmLogin.status).toBe(200);
    expect(pharmLogin.body.user.role).toBe('PHARMACY');
  });
});
