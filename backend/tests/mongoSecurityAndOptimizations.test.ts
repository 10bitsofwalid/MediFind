// backend/tests/mongoSecurityAndOptimizations.test.ts
import {
  EnvironmentValidationError,
  hasMongoUriPlaceholder,
  sanitizeConnectionError,
  validateEnvironment,
} from '../src/config/env';
import { escapeRegex, execQuery } from '../src/utils/queryHelpers';
import { Medicine } from '../src/models/Medicine';
import { Reservation } from '../src/models/Reservation';
import { AlertSubscription } from '../src/models/AlertSubscription';
import { medicineService } from '../src/services/medicineService';

describe('MongoDB URI Privacy & Backend Optimizations', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  it('detects unreplaced credential placeholders and rejects them in staging/production without leaking URI', () => {
    const placeholderUri =
      'mongodb+srv://demo_app_user:<db_password>@cluster0.example.net/medifind_prod?retryWrites=true';

    expect(hasMongoUriPlaceholder(placeholderUri)).toBe(true);
    expect(
      hasMongoUriPlaceholder(
        'mongodb+srv://demo_app_user:RealPass123@cluster0.example.net/medifind_prod'
      )
    ).toBe(false);

    let captured = '';
    try {
      validateEnvironment({
        NODE_ENV: 'production',
        MONGODB_URI: placeholderUri,
        JWT_SECRET: 'Prd_4mN8bV2cX7zL1kJ9hG3fD6sA0pO5iU8y',
      });
    } catch (err) {
      captured = err instanceof Error ? err.message : String(err);
      expect(err).toBeInstanceOf(EnvironmentValidationError);
      expect((err as EnvironmentValidationError).code).toBe('PLACEHOLDER_MONGODB_URI');
    }

    expect(captured).toContain('unreplaced credential placeholder');
    expect(captured).not.toContain('demo_app_user');
    expect(captured).not.toContain('cluster0.example.net');
  });

  it('redacts active MONGODB_URI credentials, cluster hostnames, and SRV lookups from errors', () => {
    process.env.MONGODB_URI =
      'mongodb+srv://app_secret_user:SuperSecret99@private-cluster.example.net/medifind?retryWrites=true';

    const sanitized = sanitizeConnectionError(
      new Error(
        'querySrv ENOTFOUND _mongodb._tcp.private-cluster.example.net for user app_secret_user with pass SuperSecret99'
      )
    );

    expect(sanitized).toContain('[REDACTED_MONGODB_HOST]');
    expect(sanitized).not.toContain('private-cluster.example.net');
    expect(sanitized).not.toContain('app_secret_user');
    expect(sanitized).not.toContain('SuperSecret99');
  });

  it('escapes regex metacharacters in medicine search queries safely', async () => {
    expect(escapeRegex('Napa (500+mg) [tab]*')).toBe('Napa \\(500\\+mg\\) \\[tab\\]\\*');

    const mockSort = jest.fn().mockResolvedValue([]);
    const mockLimit = jest.fn().mockReturnValue({ sort: mockSort });
    const mockFind = jest.spyOn(Medicine, 'find').mockReturnValue({ limit: mockLimit } as any);

    await medicineService.searchMedicines({
      query: '500+mg (tab)',
      strength: '500+mg',
    });

    expect(mockFind).toHaveBeenCalledTimes(1);
    const filterArg = mockFind.mock.calls[0][0] as any;
    expect(filterArg.strength).toBeInstanceOf(RegExp);
    expect(filterArg.strength.source).toBe('500\\+mg');
    expect(filterArg.$and[0].$or[0].brandName.$regex).toBe('500\\+mg');
  });

  it('execQuery applies select and lean when available and passes through plain promises', async () => {
    const mockLean = jest.fn().mockResolvedValue([{ ok: true }]);
    const mockSelect = jest.fn().mockReturnValue({ lean: mockLean });
    const res1 = await execQuery({ select: mockSelect }, { select: 'name', lean: true });
    expect(mockSelect).toHaveBeenCalledWith('name');
    expect(mockLean).toHaveBeenCalledTimes(1);
    expect(res1).toEqual([{ ok: true }]);

    const res2 = await execQuery(Promise.resolve([{ fallback: true }]), { select: 'name', lean: true });
    expect(res2).toEqual([{ fallback: true }]);
  });

  it('registers performance indexes on Reservation, AlertSubscription, and Medicine', () => {
    const reservationIdxNames = Reservation.schema.indexes().map(([, opts]) => opts.name);
    expect(reservationIdxNames).toContain('idx_reservation_customer_active_holds');
    expect(reservationIdxNames).toContain('idx_reservation_customer_created_desc');
    expect(reservationIdxNames).toContain('idx_reservation_expiry_sweep');

    const alertIdxNames = AlertSubscription.schema.indexes().map(([, opts]) => opts.name);
    expect(alertIdxNames).toContain('idx_alert_customer_medicine_active');
    expect(alertIdxNames).toContain('idx_alert_medicine_active');

    const medicineIdxNames = Medicine.schema.indexes().map(([, opts]) => opts.name);
    expect(medicineIdxNames).toContain('idx_medicine_active_brand');
    expect(medicineIdxNames).toContain('idx_medicine_generic_active_brand');
    expect(medicineIdxNames).toContain('idx_medicine_slug_id');
  });
});
