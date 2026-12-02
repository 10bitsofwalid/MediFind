// backend/tests/seedSafety.test.ts
import {
  buildSyntheticBatchFilter,
  isApprovedDemoDatabaseName,
  parseMongoDatabaseName,
  sanitizeConnectionError,
  SeedSafetyError,
  validateSeedConfig,
} from '../src/scripts/seedSafety';
import { StockHistory } from '../src/models/StockHistory';

describe('Seed & Demo Reset Safeguards (Unit)', () => {
  test('parseMongoDatabaseName extracts db name across single, multi-host, and SRV URIs', () => {
    expect(parseMongoDatabaseName('mongodb://127.0.0.1:27017/medifind_demo')).toBe('medifind_demo');
    expect(
      parseMongoDatabaseName(
        'mongodb://user:s3cr3t@host1:27017,host2:27017/medifind_demo_test?replicaSet=rs0'
      )
    ).toBe('medifind_demo_test');
    expect(
      parseMongoDatabaseName(
        'mongodb+srv://demo:pass%40word@cluster0.example.mongodb.net/medifind_staging_demo?retryWrites=true'
      )
    ).toBe('medifind_staging_demo');

    expect(parseMongoDatabaseName('mongodb://127.0.0.1:27017')).toBeNull();
    expect(parseMongoDatabaseName('mongodb://127.0.0.1:27017/')).toBeNull();
    expect(parseMongoDatabaseName('mongodb://127.0.0.1:27017/?retryWrites=true')).toBeNull();
    expect(parseMongoDatabaseName('http://localhost:27017/medifind_demo')).toBeNull();
    expect(parseMongoDatabaseName('')).toBeNull();
  });

  test('isApprovedDemoDatabaseName permits only dedicated demo/test names', () => {
    expect(isApprovedDemoDatabaseName('medifind_demo')).toBe(true);
    expect(isApprovedDemoDatabaseName('medifind-demo')).toBe(true);
    expect(isApprovedDemoDatabaseName('medifind_test')).toBe(true);
    expect(isApprovedDemoDatabaseName('medifind_demo_test')).toBe(true);
    expect(isApprovedDemoDatabaseName('medifind_staging_demo')).toBe(true);
    expect(isApprovedDemoDatabaseName('demo_medifind')).toBe(true);
    expect(isApprovedDemoDatabaseName('test_medifind_ci')).toBe(true);

    expect(isApprovedDemoDatabaseName('medifind')).toBe(false);
    expect(isApprovedDemoDatabaseName('medifind_staging')).toBe(false);
    expect(isApprovedDemoDatabaseName('medifind_prod')).toBe(false);
    expect(isApprovedDemoDatabaseName('medifind_production')).toBe(false);
    expect(isApprovedDemoDatabaseName('medifind_demo_prod')).toBe(false);
    expect(isApprovedDemoDatabaseName('medifind_prod_test')).toBe(false);
    expect(isApprovedDemoDatabaseName('test')).toBe(false);
    expect(isApprovedDemoDatabaseName('demo')).toBe(false);
    expect(isApprovedDemoDatabaseName('')).toBe(false);
  });

  test('validateSeedConfig enforces all reset preconditions', () => {
    const validResetEnv = {
      NODE_ENV: 'test',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/medifind_demo_test',
      ALLOW_DEMO_RESET: 'true',
    };

    const ok = validateSeedConfig({ argv: ['--reset'], env: validResetEnv });
    expect(ok.databaseName).toBe('medifind_demo_test');
    expect(ok.isReset).toBe(true);
    expect(ok.allowDemoReset).toBe(true);

    // Production forbidden even with confirmation and demo DB name
    expect(() =>
      validateSeedConfig({
        argv: ['--reset'],
        env: { ...validResetEnv, NODE_ENV: 'production' },
      })
    ).toThrow(SeedSafetyError);

    // Missing ALLOW_DEMO_RESET=true
    expect(() =>
      validateSeedConfig({
        argv: ['--reset'],
        env: { ...validResetEnv, ALLOW_DEMO_RESET: 'false' },
      })
    ).toThrow(/ALLOW_DEMO_RESET=true/);

    // Unapproved DB name
    expect(() =>
      validateSeedConfig({
        argv: ['--reset'],
        env: { ...validResetEnv, MONGODB_URI: 'mongodb://127.0.0.1:27017/medifind' },
      })
    ).toThrow(/unapproved database/i);

    // Dry-run works without ALLOW_DEMO_RESET=true on approved DB
    const dryRun = validateSeedConfig({
      argv: ['--reset', '--dry-run'],
      env: { NODE_ENV: 'development', MONGODB_URI: 'mongodb://127.0.0.1:27017/medifind_demo' },
    });
    expect(dryRun.isDryRun).toBe(true);
    expect(dryRun.allowDemoReset).toBe(false);
  });

  test('buildSyntheticBatchFilter never produces an empty filter', () => {
    const filter = buildSyntheticBatchFilter('batch-123');
    expect(filter).toEqual({ isDemoData: true, demoSeedBatchId: 'batch-123' });
    expect(() => buildSyntheticBatchFilter('')).toThrow(SeedSafetyError);
  });

  test('sanitizeConnectionError redacts MongoDB URIs and credentials', () => {
    const sanitized = sanitizeConnectionError(
      new Error('connect ECONNREFUSED mongodb+srv://admin:SuperSecret@cluster0.mongodb.net/medifind')
    );
    expect(sanitized).not.toContain('SuperSecret');
    expect(sanitized).not.toContain('cluster0.mongodb.net');
    expect(sanitized).toContain('[REDACTED_MONGODB_URI]');
  });

  test('StockHistory model keeps append-only delete guard intact', async () => {
    await expect(StockHistory.deleteMany({})).rejects.toThrow(/append-only audit trail/i);
  });
});
