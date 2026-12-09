// backend/src/config/env.ts
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ quiet: true } as any);
if (process.env.NODE_ENV !== 'test' && !process.env.JEST_WORKER_ID) {
  const backendEnvPath = path.resolve(__dirname, '../../.env');
  if (fs.existsSync(backendEnvPath)) {
    dotenv.config({ path: backendEnvPath, quiet: true } as any);
  }
}

export const DEV_DEFAULT_MONGO_URI = 'mongodb://127.0.0.1:27017/medifind';

let ephemeralDevJwtSecret: string | null = null;

function getEphemeralDevJwtSecret(): string {
  if (!ephemeralDevJwtSecret) {
    ephemeralDevJwtSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralDevJwtSecret;
}

export const DEFAULT_DEV_CORS_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://localhost:3000',
];

const DISALLOWED_STAGING_DB_NAMES = new Set([
  'medifind',
  'prod',
  'production',
  'live',
  'admin',
  'local',
  'config',
  'test',
]);

const DISALLOWED_PROD_DB_SEGMENTS =
  /(^|[_-])(prod|production|live|release|primary|main|master)([_-]|$)/i;

const DISALLOWED_PROD_HOST_SEGMENTS =
  /(^|[._-])(prod|production)([._-]|$)/i;

const STAGING_DB_NAME_PATTERN = /(^|[_-])(staging|stage)([_-]|$)/i;

const NON_PROD_DB_IN_PROD_PATTERN =
  /(^|[_-])(staging|stage|demo|test)([_-]|$)/i;

const KNOWN_INSECURE_SECRETS = new Set([
  'medifind_jwt_secret_dev_key_2026',
  'fallback_development_secret_medifind_2026',
  'replace_with_secure_random_jwt_secret_in_staging',
  'replace_with_secure_random_jwt_secret_in_production',
  'your_development_jwt_secret_change_in_production',
  'changeme',
  'change_me',
  'secret',
  'dev_secret',
  'jwt_secret',
  'staging_secret',
  'test_secret',
]);

export class EnvironmentValidationError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'EnvironmentValidationError';
    this.code = code;
    Object.setPrototypeOf(this, EnvironmentValidationError.prototype);
  }
}

export interface ParsedMongoConnectionInfo {
  scheme: 'mongodb' | 'mongodb+srv';
  hosts: string[];
  databaseName: string;
  hasCredentials: boolean;
  isLocalhost: boolean;
}

export interface ValidatedEnvironmentConfig {
  port: number;
  nodeEnv: string;
  mongoUri: string;
  databaseName: string;
  jwtSecret: string;
  corsOrigins: string[];
  allowSyntheticFallback: boolean;
  isFailClosed: boolean;
}

/**
 * Extracts sensitive authority segments (credentials and non-local hostnames) from a MongoDB URI
 * for defensive redaction if driver errors echo them outside the URI scheme.
 */
function extractSensitiveMongoTokens(uri: string | undefined): string[] {
  const trimmed = (uri || '').trim();
  if (!trimmed) return [];
  const schemeMatch = trimmed.match(/^(mongodb(?:\+srv)?):\/\//i);
  if (!schemeMatch) return [];

  const withoutScheme = trimmed.slice(schemeMatch[0].length);
  const pathStopIdx = withoutScheme.search(/[/?]/);
  const authority = pathStopIdx >= 0 ? withoutScheme.slice(0, pathStopIdx) : withoutScheme;
  if (!authority) return [];

  const tokens: string[] = [];
  const atIdx = authority.lastIndexOf('@');
  const hostsSegment = atIdx >= 0 ? authority.slice(atIdx + 1) : authority;
  if (atIdx >= 0) {
    const creds = authority.slice(0, atIdx);
    const colonIdx = creds.indexOf(':');
    const user = colonIdx >= 0 ? creds.slice(0, colonIdx) : creds;
    const pass = colonIdx >= 0 ? creds.slice(colonIdx + 1) : '';
    for (const candidate of [user, pass]) {
      if (candidate && candidate.length >= 4) {
        tokens.push(candidate);
        try {
          const decoded = decodeURIComponent(candidate);
          if (decoded && decoded.length >= 4 && decoded !== candidate) {
            tokens.push(decoded);
          }
        } catch {
          // ignore malformed percent encoding
        }
      }
    }
  }

  for (const rawHost of hostsSegment.split(',')) {
    const host = rawHost.trim().replace(/^\[|\]$/g, '').split(':')[0];
    if (
      host &&
      host.length >= 4 &&
      host !== '127.0.0.1' &&
      host.toLowerCase() !== 'localhost' &&
      host !== '::1'
    ) {
      tokens.push(host);
    }
  }

  return tokens;
}

/**
 * Redacts MongoDB connection strings, embedded credentials, non-local cluster hosts,
 * active JWT secrets, and bearer tokens from text.
 */
export function sanitizeConnectionError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  let sanitized = raw
    .replace(/mongodb(\+srv)?:\/\/[^\s'"]+/gi, '[REDACTED_MONGODB_URI]')
    .replace(/_mongodb\._tcp\.[A-Za-z0-9.-]+/gi, '[REDACTED_MONGODB_HOST]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[REDACTED_JWT]')
    .replace(/(password|pwd|pass|secret|token)\s*[:=]\s*[^\s,;'"&]+/gi, '$1=[REDACTED]');

  for (const token of extractSensitiveMongoTokens(process.env.MONGODB_URI)) {
    if (sanitized.includes(token)) {
      sanitized = sanitized.split(token).join('[REDACTED_MONGODB_TOKEN]');
    }
  }

  const activeSecret = (process.env.JWT_SECRET || '').trim();
  if (activeSecret.length >= 8 && sanitized.includes(activeSecret)) {
    sanitized = sanitized.split(activeSecret).join('[REDACTED_SECRET]');
  }
  if (ephemeralDevJwtSecret && sanitized.includes(ephemeralDevJwtSecret)) {
    sanitized = sanitized.split(ephemeralDevJwtSecret).join('[REDACTED_SECRET]');
  }
  return sanitized;
}

/**
 * Returns true if a MongoDB URI authority contains an unreplaced placeholder like <db_password>.
 */
export function hasMongoUriPlaceholder(uri: string | undefined): boolean {
  const trimmed = (uri || '').trim();
  if (!trimmed) return false;
  const schemeMatch = trimmed.match(/^(mongodb(?:\+srv)?):\/\//i);
  if (!schemeMatch) return false;
  const withoutScheme = trimmed.slice(schemeMatch[0].length);
  const pathStopIdx = withoutScheme.search(/[/?]/);
  const authority = pathStopIdx >= 0 ? withoutScheme.slice(0, pathStopIdx) : withoutScheme;
  return /<[^>]+>/.test(authority);
}

/**
 * Normalizes NODE_ENV to lowercase trimmed value (defaults to 'development').
 */
export function normalizeNodeEnv(raw?: string): string {
  const cleaned = (raw || '').trim().toLowerCase();
  if (!cleaned) return 'development';
  if (cleaned === 'prod') return 'production';
  return cleaned;
}

/**
 * Returns true in environments that must fail closed when MongoDB is unavailable
 * (staging and production, or when synthetic fallback is explicitly disabled).
 */
export function isFailClosedEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  const nodeEnv = normalizeNodeEnv(env.NODE_ENV);
  if (nodeEnv === 'staging' || nodeEnv === 'production') {
    return true;
  }
  return (env.DISABLE_SYNTHETIC_FALLBACK || '').trim().toLowerCase() === 'true';
}

/**
 * Returns true only in local development/test environments where synthetic fallback is permitted.
 */
export function isSyntheticFallbackAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return !isFailClosedEnvironment(env);
}

/**
 * Parses scheme, hosts, credentials presence, and explicit database name from a MongoDB URI.
 * Never returns credentials.
 */
export function parseMongoConnectionInfo(uri: string): ParsedMongoConnectionInfo | null {
  const trimmed = (uri || '').trim();
  if (!trimmed) return null;

  const schemeMatch = trimmed.match(/^(mongodb(?:\+srv)?):\/\//i);
  if (!schemeMatch) return null;

  const scheme = schemeMatch[1].toLowerCase() as 'mongodb' | 'mongodb+srv';
  const withoutScheme = trimmed.slice(schemeMatch[0].length);
  const queryIdx = withoutScheme.indexOf('?');
  const pathPart = queryIdx >= 0 ? withoutScheme.slice(0, queryIdx) : withoutScheme;

  const slashIdx = pathPart.indexOf('/');
  if (slashIdx < 0) return null;

  const authority = pathPart.slice(0, slashIdx);
  if (!authority) return null;

  const atIdx = authority.lastIndexOf('@');
  const hasCredentials = atIdx >= 0;
  const hostsSegment = hasCredentials ? authority.slice(atIdx + 1) : authority;
  if (!hostsSegment) return null;

  const hosts = hostsSegment
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);

  if (hosts.length === 0) return null;

  const rawDb = pathPart.slice(slashIdx + 1);
  if (!rawDb || rawDb.includes('/')) return null;

  let decodedDb: string;
  try {
    decodedDb = decodeURIComponent(rawDb).trim();
  } catch {
    return null;
  }

  if (!decodedDb || !/^[a-zA-Z0-9_-]+$/.test(decodedDb)) {
    return null;
  }

  const isLocalhost = hosts.every((host) => {
    const hostname = host.replace(/^\[|\]$/g, '').split(':')[0];
    return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1';
  });

  return {
    scheme,
    hosts,
    databaseName: decodedDb,
    hasCredentials,
    isLocalhost,
  };
}

/**
 * Extracts and validates the database name from a MongoDB connection URI.
 */
export function parseMongoDatabaseName(uri: string): string | null {
  return parseMongoConnectionInfo(uri)?.databaseName ?? null;
}

/**
 * Validates that a secret meets strength requirements for staging/production.
 * Never includes the secret value in error messages.
 */
export function assertStrongJwtSecret(
  secret: string | undefined,
  nodeEnv: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const trimmed = (secret || '').trim();
  if (!trimmed) {
    throw new EnvironmentValidationError(
      'MISSING_JWT_SECRET',
      `[Security Fatal] JWT_SECRET is required in ${nodeEnv} environment.`
    );
  }

  const lower = trimmed.toLowerCase();
  if (
    KNOWN_INSECURE_SECRETS.has(lower) ||
    lower.includes('replace_with') ||
    lower.includes('placeholder') ||
    lower.includes('changeme') ||
    lower.includes('your_development') ||
    lower.includes('dev_key') ||
    lower.includes('fallback_') ||
    lower.includes('example_secret')
  ) {
    throw new EnvironmentValidationError(
      'INSECURE_JWT_SECRET',
      `[Security Fatal] Insecure or placeholder JWT_SECRET detected in ${nodeEnv} environment. Set a strong random secret.`
    );
  }

  if (trimmed.length < 32) {
    throw new EnvironmentValidationError(
      'WEAK_JWT_SECRET',
      `[Security Fatal] JWT_SECRET must be at least 32 characters in ${nodeEnv} environment.`
    );
  }

  if (new Set(trimmed).size < 10) {
    throw new EnvironmentValidationError(
      'WEAK_JWT_SECRET',
      `[Security Fatal] JWT_SECRET has insufficient entropy in ${nodeEnv} environment.`
    );
  }

  if (nodeEnv === 'staging') {
    const prodJwtSecret = (env.PRODUCTION_JWT_SECRET || env.PROD_JWT_SECRET || '').trim();
    if (prodJwtSecret && prodJwtSecret === trimmed) {
      throw new EnvironmentValidationError(
        'JWT_SECRET_REUSE',
        '[Security Fatal] Staging JWT_SECRET must not reuse the production JWT_SECRET.'
      );
    }
  }

  if (nodeEnv === 'production') {
    const stagingJwtSecret = (env.STAGING_JWT_SECRET || '').trim();
    if (stagingJwtSecret && stagingJwtSecret === trimmed) {
      throw new EnvironmentValidationError(
        'JWT_SECRET_REUSE',
        '[Security Fatal] Production JWT_SECRET must not reuse the staging JWT_SECRET.'
      );
    }
  }

  return trimmed;
}

/**
 * Validates that staging is configured with an explicit, isolated staging database
 * and cannot reuse production connection strings, database names, or local defaults.
 * Never logs or throws raw URIs or credentials.
 */
export function assertStagingDatabaseIsolation(
  mongoUri: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): ParsedMongoConnectionInfo {
  const trimmedUri = (mongoUri || '').trim();
  if (!trimmedUri) {
    throw new EnvironmentValidationError(
      'MISSING_MONGODB_URI',
      '[Isolation Fatal] Explicit MONGODB_URI is required in staging. Local or production defaults are not allowed.'
    );
  }

  if (hasMongoUriPlaceholder(trimmedUri)) {
    throw new EnvironmentValidationError(
      'PLACEHOLDER_MONGODB_URI',
      '[Config Fatal] Staging MONGODB_URI contains an unreplaced credential placeholder. Set the real database password in your secret environment.'
    );
  }

  const info = parseMongoConnectionInfo(trimmedUri);
  if (!info) {
    throw new EnvironmentValidationError(
      'INVALID_MONGODB_URI',
      '[Isolation Fatal] Staging MONGODB_URI must be a valid mongodb:// or mongodb+srv:// URI with an explicit database name.'
    );
  }

  const dbLower = info.databaseName.toLowerCase();

  if (DISALLOWED_STAGING_DB_NAMES.has(dbLower)) {
    throw new EnvironmentValidationError(
      'ISOLATION_VIOLATION',
      `[Isolation Fatal] Staging database name "${info.databaseName}" is not isolated. Use a dedicated staging database (e.g. medifind_staging).`
    );
  }

  if (DISALLOWED_PROD_DB_SEGMENTS.test(info.databaseName)) {
    throw new EnvironmentValidationError(
      'ISOLATION_VIOLATION',
      `[Isolation Fatal] Staging database name "${info.databaseName}" appears to target a production or live database.`
    );
  }

  for (const host of info.hosts) {
    const hostname = host.replace(/^\[|\]$/g, '').split(':')[0];
    if (DISALLOWED_PROD_HOST_SEGMENTS.test(hostname)) {
      throw new EnvironmentValidationError(
        'ISOLATION_VIOLATION',
        '[Isolation Fatal] Staging MONGODB_URI must not target a production database host.'
      );
    }
  }

  // Check against explicit production references when provided in environment
  const prodUriRaw = (env.PRODUCTION_MONGODB_URI || env.PROD_MONGODB_URI || '').trim();
  if (prodUriRaw) {
    if (prodUriRaw === trimmedUri) {
      throw new EnvironmentValidationError(
        'PRODUCTION_URI_REUSE',
        '[Isolation Fatal] Staging MONGODB_URI cannot match the production MONGODB_URI.'
      );
    }
    const prodInfo = parseMongoConnectionInfo(prodUriRaw);
    if (prodInfo) {
      if (prodInfo.databaseName.toLowerCase() === dbLower) {
        throw new EnvironmentValidationError(
          'PRODUCTION_DB_REUSE',
          `[Isolation Fatal] Staging database "${info.databaseName}" matches the configured production database name.`
        );
      }
      const sameHosts =
        prodInfo.hosts.length === info.hosts.length &&
        prodInfo.hosts.every((h) => info.hosts.includes(h));
      if (sameHosts && !info.isLocalhost && prodInfo.databaseName.toLowerCase() === dbLower) {
        throw new EnvironmentValidationError(
          'PRODUCTION_URI_REUSE',
          '[Isolation Fatal] Staging MONGODB_URI points to the same production database target.'
        );
      }
    }
  }

  const prodDbExplicit = (
    env.PRODUCTION_DATABASE_NAME ||
    env.PROD_DATABASE_NAME ||
    env.PROD_DB_NAME ||
    ''
  ).trim();
  if (prodDbExplicit && prodDbExplicit.toLowerCase() === dbLower) {
    throw new EnvironmentValidationError(
      'PRODUCTION_DB_REUSE',
      `[Isolation Fatal] Staging database "${info.databaseName}" matches the configured production database name.`
    );
  }

  if (!STAGING_DB_NAME_PATTERN.test(info.databaseName)) {
    throw new EnvironmentValidationError(
      'ISOLATION_VIOLATION',
      `[Isolation Fatal] Staging database name "${info.databaseName}" cannot be confirmed as isolated staging storage. Include "staging" in the database name (e.g. medifind_staging).`
    );
  }

  return info;
}

/**
 * Validates that production is configured with an explicit non-staging/non-demo database.
 */
export function assertProductionDatabaseConfig(
  mongoUri: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): ParsedMongoConnectionInfo {
  const trimmedUri = (mongoUri || '').trim();
  if (!trimmedUri) {
    throw new EnvironmentValidationError(
      'MISSING_MONGODB_URI',
      '[Config Fatal] Explicit MONGODB_URI is required in production.'
    );
  }

  if (hasMongoUriPlaceholder(trimmedUri)) {
    throw new EnvironmentValidationError(
      'PLACEHOLDER_MONGODB_URI',
      '[Config Fatal] Production MONGODB_URI contains an unreplaced credential placeholder. Set the real database password in your secret environment.'
    );
  }

  const info = parseMongoConnectionInfo(trimmedUri);
  if (!info) {
    throw new EnvironmentValidationError(
      'INVALID_MONGODB_URI',
      '[Config Fatal] Production MONGODB_URI must be a valid mongodb:// or mongodb+srv:// URI with an explicit database name.'
    );
  }

  if (NON_PROD_DB_IN_PROD_PATTERN.test(info.databaseName)) {
    throw new EnvironmentValidationError(
      'ISOLATION_VIOLATION',
      `[Isolation Fatal] Production database name "${info.databaseName}" must not target a staging, demo, or test database.`
    );
  }

  const stagingUriRaw = (env.STAGING_MONGODB_URI || '').trim();
  if (stagingUriRaw) {
    const stagingInfo = parseMongoConnectionInfo(stagingUriRaw);
    if (
      stagingUriRaw === trimmedUri ||
      (stagingInfo && stagingInfo.databaseName.toLowerCase() === info.databaseName.toLowerCase())
    ) {
      throw new EnvironmentValidationError(
        'ISOLATION_VIOLATION',
        '[Isolation Fatal] Production MONGODB_URI must be isolated from staging.'
      );
    }
  }

  return info;
}

/**
 * Validates runtime configuration for the active environment.
 * Fails immediately with non-sensitive messages if staging/production isolation or secrets are invalid.
 */
export function validateEnvironment(
  env: NodeJS.ProcessEnv = process.env
): ValidatedEnvironmentConfig {
  const nodeEnv = normalizeNodeEnv(env.NODE_ENV);
  const rawPort = (env.PORT || '5000').trim();
  const port = Number.parseInt(rawPort, 10);
  if (!Number.isFinite(port) || port <= 0 || port > 65535) {
    throw new EnvironmentValidationError(
      'INVALID_PORT',
      `Invalid PORT value configured for ${nodeEnv} environment.`
    );
  }

  const envCors = getCorsOrigins(env);

  if (nodeEnv === 'staging') {
    if ((env.ALLOW_SYNTHETIC_FALLBACK || '').trim().toLowerCase() === 'true') {
      throw new EnvironmentValidationError(
        'FORBIDDEN_FALLBACK',
        '[Isolation Fatal] Synthetic in-memory fallback is strictly prohibited in staging.'
      );
    }

    const dbInfo = assertStagingDatabaseIsolation(env.MONGODB_URI, env);
    const jwtSecret = assertStrongJwtSecret(env.JWT_SECRET, 'staging', env);

    return {
      port,
      nodeEnv,
      mongoUri: env.MONGODB_URI!.trim(),
      databaseName: dbInfo.databaseName,
      jwtSecret,
      corsOrigins: envCors,
      allowSyntheticFallback: false,
      isFailClosed: true,
    };
  }

  if (nodeEnv === 'production') {
    if ((env.ALLOW_SYNTHETIC_FALLBACK || '').trim().toLowerCase() === 'true') {
      throw new EnvironmentValidationError(
        'FORBIDDEN_FALLBACK',
        '[Isolation Fatal] Synthetic in-memory fallback is strictly prohibited in production.'
      );
    }

    const dbInfo = assertProductionDatabaseConfig(env.MONGODB_URI, env);
    const jwtSecret = assertStrongJwtSecret(env.JWT_SECRET, 'production', env);

    return {
      port,
      nodeEnv,
      mongoUri: env.MONGODB_URI!.trim(),
      databaseName: dbInfo.databaseName,
      jwtSecret,
      corsOrigins: envCors,
      allowSyntheticFallback: false,
      isFailClosed: true,
    };
  }

  const mongoUri = (env.MONGODB_URI || '').trim() || DEV_DEFAULT_MONGO_URI;
  const databaseName = parseMongoDatabaseName(mongoUri) || 'medifind';
  const allowSyntheticFallback =
    (env.DISABLE_SYNTHETIC_FALLBACK || '').trim().toLowerCase() !== 'true';
  const jwtSecret = getJwtSecret(env);

  return {
    port,
    nodeEnv,
    mongoUri,
    databaseName,
    jwtSecret,
    corsOrigins: envCors.length > 0 ? envCors : DEFAULT_DEV_CORS_ORIGINS,
    allowSyntheticFallback,
    isFailClosed: !allowSyntheticFallback,
  };
}

/**
 * Resolves allowed CORS origins for the active environment.
 * Fail-closed environments default to [] (deny cross-origin) when CORS_ORIGIN is unset.
 */
function normalizeCorsOrigin(raw: string): string {
  const cleaned = raw.trim().replace(/^['"]+|['"]+$/g, '').trim().replace(/\/+$/, '');
  if (!cleaned) return '';
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(cleaned)) {
    return `http://${cleaned}`;
  }
  return `https://${cleaned}`;
}

export function getCorsOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const envCors = env.CORS_ORIGIN
    ? env.CORS_ORIGIN.split(',').map(normalizeCorsOrigin).filter(Boolean)
    : [];

  const vercelHosts = [
    env.VERCEL_URL,
    env.VERCEL_BRANCH_URL,
    env.VERCEL_PROJECT_PRODUCTION_URL,
  ]
    .map((h) => (h || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, ''))
    .filter(Boolean)
    .map((h) => `https://${h}`);

  const combined = Array.from(new Set([...envCors, ...vercelHosts]));

  if (isFailClosedEnvironment(env)) {
    return combined;
  }
  return combined.length > 0 ? combined : DEFAULT_DEV_CORS_ORIGINS;
}

/**
 * Resolves the JWT secret for signing and verifying tokens.
 * In fail-closed environments (staging/production), refuses missing, weak, or hardcoded defaults.
 * In isolated local development/test only, falls back to an ephemeral per-process random secret if unset.
 */
export function getJwtSecret(env: NodeJS.ProcessEnv = process.env): string {
  const nodeEnv = normalizeNodeEnv(env.NODE_ENV);
  if (isFailClosedEnvironment(env)) {
    return assertStrongJwtSecret(env.JWT_SECRET, nodeEnv, env);
  }
  return (env.JWT_SECRET || '').trim() || getEphemeralDevJwtSecret();
}

const initialNodeEnv = normalizeNodeEnv(process.env.NODE_ENV);

export const ENV = {
  PORT: process.env.PORT ? parseInt(process.env.PORT, 10) : 5000,
  NODE_ENV: initialNodeEnv,
  MONGODB_URI: (process.env.MONGODB_URI || '').trim() || DEV_DEFAULT_MONGO_URI,
  get JWT_SECRET(): string {
    return getJwtSecret(process.env);
  },
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  get CORS_ORIGIN(): string[] {
    return getCorsOrigins(process.env);
  },
  STALE_HOURS_THRESHOLD: process.env.STALE_HOURS_THRESHOLD
    ? parseInt(process.env.STALE_HOURS_THRESHOLD, 10)
    : 24,
  DEFAULT_SEARCH_RADIUS_KM: process.env.DEFAULT_SEARCH_RADIUS_KM
    ? parseInt(process.env.DEFAULT_SEARCH_RADIUS_KM, 10)
    : 15,
  ALLOW_DEMO_RESET: process.env.ALLOW_DEMO_RESET === 'true',
  DEMO_SEED_BATCH_ID: process.env.DEMO_SEED_BATCH_ID || 'medifind-staging-demo-v1',
};
