// backend/tests/stagingIsolation.test.ts
import {
  EnvironmentValidationError,
  getJwtSecret,
  isFailClosedEnvironment,
  isSyntheticFallbackAllowed,
  sanitizeConnectionError,
  validateEnvironment,
} from '../src/config/env';
import { resetDatabaseReadiness } from '../src/config/database';
import * as stockService from '../src/services/stockService';
import * as pharmacyService from '../src/services/pharmacyService';
import * as systemSettingService from '../src/services/systemSettingService';
import { app as customerApp } from '../src/app';
import serverApp from '../src/server';
import { createTestClient } from '../src/utils/testClient';

const STRONG_STAGING_SECRET = 'Stg_9xK2mP7qR4vW8zB3nL6cF1jH5tY0dA2e';
const STRONG_PROD_SECRET = 'Prd_4mN8bV2cX7zL1kJ9hG3fD6sA0pO5iU8y';

describe('Staging Isolation & Fail-Closed Database Behavior (Unit & Route Guards)', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...originalEnv };
    resetDatabaseReadiness();
  });

  describe('1. Configuration and Production Isolation Validation', () => {
    it('rejects missing, malformed, or default local MONGODB_URI in staging', () => {
      expect(() =>
        validateEnvironment({
          NODE_ENV: 'staging',
          JWT_SECRET: STRONG_STAGING_SECRET,
        })
      ).toThrow(EnvironmentValidationError);

      expect(() =>
        validateEnvironment({
          NODE_ENV: 'staging',
          MONGODB_URI: '   ',
          JWT_SECRET: STRONG_STAGING_SECRET,
        })
      ).toThrow(/Explicit MONGODB_URI is required/i);

      expect(() =>
        validateEnvironment({
          NODE_ENV: 'staging',
          MONGODB_URI: 'mongodb://127.0.0.1:27017/medifind',
          JWT_SECRET: STRONG_STAGING_SECRET,
        })
      ).toThrow(/not isolated/i);

      expect(() =>
        validateEnvironment({
          NODE_ENV: 'staging',
          MONGODB_URI: 'mongodb+srv://stg_user:SecretPass123@cluster.example.net',
          JWT_SECRET: STRONG_STAGING_SECRET,
        })
      ).toThrow(/explicit database name/i);
    });

    it('rejects missing, placeholder, weak, or reused JWT_SECRET in staging', () => {
      const validStagingUri =
        'mongodb+srv://stg_user:StgPass99@stg-cluster.example.net/medifind_staging?retryWrites=true';

      for (const badSecret of [
        undefined,
        '',
        'short_secret',
        'medifind_jwt_secret_dev_key_2026',
        'fallback_development_secret_medifind_2026',
        'replace_with_secure_random_jwt_secret_in_staging',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      ]) {
        expect(() =>
          validateEnvironment({
            NODE_ENV: 'staging',
            MONGODB_URI: validStagingUri,
            JWT_SECRET: badSecret,
          })
        ).toThrow(EnvironmentValidationError);
      }

      expect(() =>
        validateEnvironment({
          NODE_ENV: 'staging',
          MONGODB_URI: validStagingUri,
          JWT_SECRET: STRONG_PROD_SECRET,
          PRODUCTION_JWT_SECRET: STRONG_PROD_SECRET,
        })
      ).toThrow(/reuse/i);
    });

    it('rejects production URIs, production database names, and production hostnames in staging', () => {
      const prodUri =
        'mongodb+srv://prod_user:ProdSecret99@prod-cluster.example.net/medifind_prod?retryWrites=true';

      for (const badUri of [
        prodUri,
        'mongodb+srv://stg_user:StgSecret99@stg-cluster.example.net/medifind_prod',
        'mongodb+srv://stg_user:StgSecret99@stg-cluster.example.net/medifind_production',
        'mongodb+srv://stg_user:StgSecret99@stg-cluster.example.net/medifind_staging_prod',
        'mongodb+srv://stg_user:StgSecret99@stg-cluster.example.net/medifind_live',
        'mongodb+srv://stg_user:StgSecret99@prod-cluster.example.net/medifind_staging',
        'mongodb+srv://stg_user:StgSecret99@stg-cluster.example.net/app_primary_db',
      ]) {
        expect(() =>
          validateEnvironment({
            NODE_ENV: 'staging',
            MONGODB_URI: badUri,
            JWT_SECRET: STRONG_STAGING_SECRET,
          })
        ).toThrow(EnvironmentValidationError);
      }

      expect(() =>
        validateEnvironment({
          NODE_ENV: 'staging',
          MONGODB_URI:
            'mongodb+srv://stg_user:StgSecret99@stg-cluster.example.net/medifind_staging',
          PRODUCTION_MONGODB_URI:
            'mongodb+srv://other_user:OtherPass@other-cluster.example.net/medifind_staging',
          JWT_SECRET: STRONG_STAGING_SECRET,
        })
      ).toThrow(/matches the configured production database/i);

      expect(() =>
        validateEnvironment({
          NODE_ENV: 'staging',
          MONGODB_URI:
            'mongodb+srv://stg_user:StgSecret99@stg-cluster.example.net/medifind_staging',
          PRODUCTION_DATABASE_NAME: 'medifind_staging',
          JWT_SECRET: STRONG_STAGING_SECRET,
        })
      ).toThrow(/matches the configured production database/i);
    });

    it('rejects attempts to force synthetic fallback in staging and accepts valid isolated config', () => {
      const validStagingUri =
        'mongodb+srv://stg_user:StgSecret99@stg-cluster.example.net/medifind_staging?retryWrites=true&w=majority';

      expect(() =>
        validateEnvironment({
          NODE_ENV: 'staging',
          MONGODB_URI: validStagingUri,
          JWT_SECRET: STRONG_STAGING_SECRET,
          ALLOW_SYNTHETIC_FALLBACK: 'true',
        })
      ).toThrow(/prohibited in staging/i);

      const ok = validateEnvironment({
        NODE_ENV: 'staging',
        MONGODB_URI: validStagingUri,
        PRODUCTION_MONGODB_URI:
          'mongodb+srv://prd_user:PrdSecret99@prd-cluster.example.net/medifind_prod',
        JWT_SECRET: STRONG_STAGING_SECRET,
        CORS_ORIGIN: 'https://staging.medifind.example',
      });

      expect(ok.nodeEnv).toBe('staging');
      expect(ok.databaseName).toBe('medifind_staging');
      expect(ok.allowSyntheticFallback).toBe(false);
      expect(ok.isFailClosed).toBe(true);
      expect(ok.corsOrigins).toEqual(['https://staging.medifind.example']);
      expect(isFailClosedEnvironment({ NODE_ENV: 'staging' })).toBe(true);
      expect(isSyntheticFallbackAllowed({ NODE_ENV: 'staging' })).toBe(false);
    });

    it('never exposes credentials, URIs, or secrets in validation errors or sanitized logs', () => {
      const secretUri =
        'mongodb+srv://stg_secret_user:SuperSecretPass987@internal-stg-host.private.net/medifind_prod';
      let capturedMessage = '';
      try {
        validateEnvironment({
          NODE_ENV: 'staging',
          MONGODB_URI: secretUri,
          JWT_SECRET: STRONG_STAGING_SECRET,
        });
      } catch (err) {
        capturedMessage = err instanceof Error ? err.message : String(err);
      }

      expect(capturedMessage).not.toContain('stg_secret_user');
      expect(capturedMessage).not.toContain('SuperSecretPass987');
      expect(capturedMessage).not.toContain('internal-stg-host.private.net');
      expect(capturedMessage).not.toContain('mongodb+srv://');

      const sanitized = sanitizeConnectionError(
        new Error(
          `connect ECONNREFUSED ${secretUri} with Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig`
        )
      );
      expect(sanitized).toContain('[REDACTED_MONGODB_URI]');
      expect(sanitized).toContain('Bearer [REDACTED_TOKEN]');
      expect(sanitized).not.toContain('SuperSecretPass987');
      expect(sanitized).not.toContain('internal-stg-host');
    });
  });

  describe('2. Fail-Closed Service & HTTP Route Guards in Staging', () => {
    it('disables synthetic fallback and rejects service reads/writes when disconnected', async () => {
      process.env.NODE_ENV = 'staging';
      process.env.MONGODB_URI =
        'mongodb+srv://stg_user:StgPass99@stg-cluster.example.net/medifind_staging';
      process.env.JWT_SECRET = STRONG_STAGING_SECRET;
      resetDatabaseReadiness();

      expect(pharmacyService.getAllInMemoryPharmacies()).toEqual([]);
      expect(stockService.getAllInMemoryStocks()).toEqual([]);
      expect(getJwtSecret()).toBe(STRONG_STAGING_SECRET);

      await expect(stockService.searchCatalogue('Napa')).rejects.toMatchObject({
        code: 'DATABASE_UNAVAILABLE',
        status: 503,
      });
      await expect(stockService.findMedicineById('med_paracetamol_500')).rejects.toMatchObject({
        code: 'DATABASE_UNAVAILABLE',
        status: 503,
      });
      await expect(pharmacyService.findPharmacyByOwner('owner_001')).rejects.toMatchObject({
        code: 'DATABASE_UNAVAILABLE',
        status: 503,
      });
      await expect(systemSettingService.getQualityThresholds()).rejects.toMatchObject({
        code: 'DATABASE_UNAVAILABLE',
        status: 503,
      });
      await expect(systemSettingService.setQualityThresholds({ staleThresholdHours: 12 })).rejects.toMatchObject({
        code: 'DATABASE_UNAVAILABLE',
        status: 503,
      });
    });

    it('returns 200 liveness, 503 readiness, and 503 DATABASE_UNAVAILABLE on all DB routes when disconnected', async () => {
      process.env.NODE_ENV = 'staging';
      process.env.MONGODB_URI =
        'mongodb+srv://stg_user:StgPass99@stg-cluster.example.net/medifind_staging';
      process.env.JWT_SECRET = STRONG_STAGING_SECRET;
      resetDatabaseReadiness();

      const serverReq = createTestClient(serverApp);
      const customerReq = createTestClient(customerApp as any);

      const healthRes = await serverReq.get('/api/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.env).toBe('staging');
      expect(healthRes.body.database).toBe('disconnected');
      expect(healthRes.body.mode).toBe('unavailable');
      expect(healthRes.body.ready).toBe(false);

      const readyRes = await serverReq.get('/api/ready');
      expect(readyRes.status).toBe(503);
      expect(readyRes.body.ready).toBe(false);
      expect(readyRes.body.code).toBe('DATABASE_UNAVAILABLE');
      expect(readyRes.body.env).toBe('staging');

      const customerReadyRes = await customerReq.get('/ready');
      expect(customerReadyRes.status).toBe(503);
      expect(customerReadyRes.body.ready).toBe(false);

      const readMeds = await serverReq.get('/api/medicines?q=Napa');
      expect(readMeds.status).toBe(503);
      expect(readMeds.body.error.code).toBe('DATABASE_UNAVAILABLE');

      const readAvail = await serverReq.get('/api/availability/search?query=Napa');
      expect(readAvail.status).toBe(503);
      expect(readAvail.body.error.code).toBe('DATABASE_UNAVAILABLE');

      const readV1Meds = await customerReq.get('/api/v1/medicines');
      expect(readV1Meds.status).toBe(503);
      expect(readV1Meds.body.error.code).toBe('DATABASE_UNAVAILABLE');

      const writeRegister = await serverReq.post('/api/auth/register').send({
        name: 'Outage User',
        email: 'outage@medifind.example',
        password: 'OutagePassword123!',
      });
      expect(writeRegister.status).toBe(503);
      expect(writeRegister.body.error.code).toBe('DATABASE_UNAVAILABLE');

      const writeApp = await serverReq.post('/api/owner/pharmacy-applications').send({});
      expect(writeApp.status).toBe(503);
      expect(writeApp.body.error.code).toBe('DATABASE_UNAVAILABLE');

      const writeSettings = await serverReq
        .patch('/api/admin/settings/quality-thresholds')
        .send({ staleThresholdHours: 12 });
      expect(writeSettings.status).toBe(503);
      expect(writeSettings.body.error.code).toBe('DATABASE_UNAVAILABLE');
    });
  });
});
