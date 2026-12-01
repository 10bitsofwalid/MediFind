# MediFind Staging Isolation & Fail-Closed Database Runbook

This runbook documents how MediFind enforces strict database isolation and fail-closed behavior in `NODE_ENV=staging`. Production configuration must **never** be modified, reused, or deployed from staging tooling.

---

## 1. Required Staging Configuration Variables

Configure staging environment variables using your secret manager or deployment platform (never commit `.env` files or real credentials to Git):

| Variable | Required in Staging | Description & Validation Rules |
|---|---|---|
| `NODE_ENV` | Yes | Must be `staging`. Unconditionally disables synthetic in-memory fallback. |
| `PORT` | Optional (default `5000`) | Valid TCP port (`1`–`65535`). |
| `MONGODB_URI` | **Yes** | Explicit `mongodb://` or `mongodb+srv://` URI pointing to a dedicated staging database/cluster (for example `mongodb+srv://<staging_app_user>:<staging_app_password>@<staging_cluster>.mongodb.net/medifind_staging?retryWrites=true&w=majority`). Must include an explicit database name containing `staging` or `stage` (e.g. `medifind_staging`). Rejects local defaults (`medifind`), production/live names (`prod`, `production`, `live`, `primary`, `main`, `master`), and production cluster hostnames. |
| `JWT_SECRET` | **Yes** | Independent random secret of at least 32 characters with high entropy. Placeholders, development defaults, and production secrets are rejected at startup. |
| `JWT_EXPIRES_IN` | Optional (default `7d`) | Token TTL (e.g. `1d` or `7d`). |
| `CORS_ORIGIN` | Recommended | Comma-separated staging frontend origins (e.g. `https://<staging_frontend_host>`). Defaults to empty (`[]`) if unset in staging. |
| `STALE_THRESHOLD_HOURS` | Optional (default `24`) | Stock freshness threshold in hours. |
| `UNVERIFIED_REPORT_THRESHOLD` | Optional (default `3`) | Discrepancy report threshold. |
| `DEFAULT_SEARCH_RADIUS_KM` | Optional (default `15`) | Default geospatial search radius. |
| `ALLOW_DEMO_RESET` | Optional (default `false`) | Keep `false` on persistent staging databases. Demo reset refuses `medifind_staging` even if set. |

Optional CI/verification guard variables (if provided during pre-deploy checks):
- `PRODUCTION_DATABASE_NAME` — Startup rejects `MONGODB_URI` if its database name matches.
- `PRODUCTION_MONGODB_URI` — Startup rejects `MONGODB_URI` if the URI or database matches.
- `PRODUCTION_JWT_SECRET` — Startup rejects `JWT_SECRET` if it matches production.

> **Synthetic Fallback Guard:** Setting `ALLOW_SYNTHETIC_FALLBACK=true` in `NODE_ENV=staging` causes immediate startup failure (`FORBIDDEN_FALLBACK`).

---

## 2. Provisioning a Separate Staging Database & Least-Privilege User

### Dedicated Database / Cluster
1. Provision a separate MongoDB 6+ cluster (recommended) or dedicated staging logical database (`medifind_staging`) isolated from production (`medifind_prod`).
2. Confirm network access rules (IP allowlist / VPC peering / PrivateLink) allow only the staging backend runtime and authorized administrative jump hosts—never cross-allow production workloads.
3. Ensure automated snapshots/backups for staging are stored separately from production backups.

### Least-Privilege Staging Application User
Create a dedicated database user (`<staging_app_user>`) with credentials distinct from production and development. Grant permissions **only** on the `medifind_staging` database:

- **MongoDB Built-in Scoped Role (Recommended):**
  - Role: `readWrite` on database `medifind_staging` only.
- **Equivalent Granular Custom Role Actions (on `medifind_staging` only):**
  - Collection CRUD: `find`, `insert`, `update`, `remove`
  - Index & startup verification: `createIndex`, `listIndexes`, `listCollections`
  - Database ping runs `{ ping: 1 }` against the connected `medifind_staging` database (no `admin` database privileges required).
- **Explicitly Prohibited Privileges:**
  - Do **not** grant `readWriteAnyDatabase`, `dbAdminAnyDatabase`, `userAdmin`, `userAdminAnyDatabase`, `clusterAdmin`, `dropDatabase`, or `root`.
  - Do **not** grant any role on production databases or `admin`/`local`/`config`.

Example `mongosh` provisioning template (replace placeholders in a secure session; never save credentials to disk or logs):

```javascript
// Run against the staging cluster's admin or $external auth database as a provisioning admin
use admin;
db.createUser({
  user: "<staging_app_user>",
  pwd: passwordPrompt(), // Prompts interactively; avoids shell history exposure
  roles: [
    { role: "readWrite", db: "medifind_staging" }
  ]
});
```

---

## 3. Startup, Readiness, Outage, and Recovery Behavior

### Startup (`backend/src/server.ts`)
1. `validateEnvironment()` validates `NODE_ENV`, `PORT`, `MONGODB_URI` isolation, and `JWT_SECRET` strength **before** binding any port.
   - Missing/weak secrets, local default fallback (`medifind`), or production database overlap throw `EnvironmentValidationError` and exit non-zero without printing credentials or URIs.
2. `connectAndVerifyDatabase()` connects to `MONGODB_URI` and runs `verifyDatabaseReadiness()`:
   - Executes `{ ping: 1 }` against the configured database.
   - Runs `syncAllDatabaseIndexes()` (`.init()` across all 9 Mongoose models, including `2dsphere` and text indexes).
   - Marks `startupChecksCompleted = true` and `indexesSynchronized = true` **only** after both succeed.
3. If MongoDB is initially unreachable at boot in `staging`:
   - The server logs a sanitized warning (database name only; URI/credentials redacted), keeps synthetic fallback disabled, reports `503` on readiness probes, and retries connection + verification in the background.

### Liveness vs. Readiness Semantics
- **Liveness** (`GET /health`, `GET /api/health`, `GET /live`, `GET /api/live`, `GET /api/v1/health`):
  - Indicates the Node/Express process is running. Returns HTTP `200`.
  - Reports non-sensitive state: `env`, `database` (`connected` | `disconnected` | `connecting` | `disconnecting`), `ready` (`boolean`), `mode` (`mongodb` in healthy staging; `unavailable` during outage—never `synthetic_development_fallback`), and `checks`.
- **Readiness** (`GET /ready`, `GET /api/ready`, `GET /health/ready`, `GET /api/health/ready`, `GET /api/v1/ready`):
  - Indicates the server can safely serve staging traffic.
  - Returns HTTP `200` (`{ ready: true, status: "ready", env: "staging", database: "connected", mode: "mongodb", checks: { database: "connected", indexes: "ready", startup: "completed" } }`) **only** when:
    1. `mongoose.connection.readyState === 1`
    2. Startup checks and schema index verification have completed
    3. Live `{ ping: 1 }` succeeds
  - Returns HTTP `503` (`{ ready: false, status: "not_ready", code: "DATABASE_UNAVAILABLE", env: "staging", mode: "unavailable", ... }`) whenever MongoDB is disconnected, connecting, failing ping, or missing startup index checks.
  - Never exposes connection strings, credentials, internal hostnames, or raw driver stack traces.

### Outage & Recovery Behavior
- **During an outage:**
  - `requireDatabaseReady` middleware and service-level `assertDatabaseAvailable()` guards immediately reject all database-dependent reads and writes (auth, medicines, availability, owner onboarding/profile/inventory/history, admin settings/moderation, reservations, alert subscriptions) with HTTP `503` and `{ error: { code: "DATABASE_UNAVAILABLE", message: "..." } }`.
  - Synthetic fixtures and in-memory maps are never read or mutated in `staging`.
  - Mock session tokens (`local_session_*`, `test_*`) and `x-test-role` headers are rejected in `staging`.
- **During recovery:**
  - On `disconnected`, `close`, or `error` events, `indexesSynchronized` and `startupChecksCompleted` are immediately reset to `false`.
  - When MongoDB comes back online, readiness stays `503` until `verifyDatabaseReadiness()` confirms `{ ping: 1 }` and synchronizes required indexes.
  - Once checks pass, readiness returns `200` and routes serve live data from the staging database (no stale synthetic state).

---

## 4. Verifying Staging Isolation Without Printing Secrets

1. **Check Environment & Readiness Probes (no secrets printed):**
   ```bash
   curl -sS https://<staging_api_host>/api/health
   curl -i -sS https://<staging_api_host>/api/ready
   ```
   Verify `"env": "staging"`, `"database": "connected"`, `"mode": "mongodb"`, and `"ready": true`, and confirm zero hostnames/URIs/secrets appear in the JSON.

2. **Check Configured Database Name Without Printing `MONGODB_URI`:**
   On the staging host (using Node without echoing `MONGODB_URI`):
   ```bash
   node -e "const { validateEnvironment } = require('./backend/dist/config/env.js'); const cfg = validateEnvironment(); console.log({ env: cfg.nodeEnv, database: cfg.databaseName, failClosed: cfg.isFailClosed, syntheticFallback: cfg.allowSyntheticFallback });"
   ```
   Confirm output shows `env: 'staging'`, `database: 'medifind_staging'`, `failClosed: true`, `syntheticFallback: false`.

3. **Run Automated Staging Isolation & Outage Verification (disposable `MongoMemoryServer`):**
   ```bash
   npm run lint --prefix backend
   npm test --prefix backend -- tests/stagingIsolation.test.ts
   npm run build --prefix backend
   node --test backend/tests/stagingOutageAndIsolation.test.mjs
   ```

---

## 5. Safe Procedures for Testing a Database Outage

Never disrupt production or shared customer traffic. Perform outage drills only in an isolated staging slot or disposable test environment:

1. **Pre-outage Baseline:**
   - Confirm `GET /api/ready` returns `200` with `"env": "staging"` and `"database": "connected"`.
   - Record baseline document counts in `medifind_staging` (e.g. `Pharmacies`, `Stocks`).
2. **Induce Controlled Outage (choose one):**
   - Temporarily block egress from the staging backend container/security group to the staging MongoDB port, **or** pause the isolated staging MongoDB service/pod.
3. **Verify Fail-Closed Behavior:**
   - `GET /api/health` returns HTTP `200` with `"mode": "unavailable"`, `"database": "disconnected"`, `"ready": false`.
   - `GET /api/ready` returns HTTP `503` with `"code": "DATABASE_UNAVAILABLE"`, `"ready": false`.
   - Read probe (`GET /api/medicines?q=Napa`, `GET /api/availability/search?query=Napa`) returns HTTP `503` (`DATABASE_UNAVAILABLE`), **not** synthetic medicines or pharmacies.
   - Write probe (`POST /api/auth/register`, `POST /api/owner/pharmacy-applications`, `PATCH /api/admin/settings/quality-thresholds`) returns HTTP `503` (`DATABASE_UNAVAILABLE`).
   - Inspect staging logs to verify no `mongodb://`, `mongodb+srv://`, passwords, or JWT secrets were logged.
4. **Restore Connectivity & Verify Recovery:**
   - Restore network access / restart the staging MongoDB service.
   - Poll `GET /api/ready` until it transitions from `503` to `200` (`checks.indexes === "ready"`, `checks.startup === "completed"`).
   - Verify document counts in `medifind_staging` match the pre-outage baseline (no failed-outage writes persisted) and normal reads/writes succeed.

---

## 6. Restricted Admin Access, Demo Credential Lifecycle & Secret Scanning

### Restricted Administrator Access
- Public registration (`POST /api/auth/register` and `POST /api/v1/auth/register`) strictly rejects `ADMIN` / `ADMINISTRATOR` roles (`403`).
- All `/admin/*` and `/api/admin/*` routes enforce `requireAuth` and `requireAdminRole` (`401` if unauthenticated, `403` for `CUSTOMER` or `PHARMACY` roles).
- Provision team administrators solely via `npm run admin:provision --prefix backend` using secret-manager credentials (`ADMIN_EMAIL`, `ADMIN_PASSWORD` >= 14 chars). Never share demo passwords with administrator accounts.

### Demo Account Provisioning, Expiration, Disabling & Rotation
- Demo accounts receive minimum required roles (`CUSTOMER`, `PHARMACY`), distinct per-account secrets via `DEMO_CUSTOMER_PASSWORD`, `DEMO_OWNER_PASSWORD`, and `DEMO_PENDING_OWNER_PASSWORD`, and an automatic `demoExpiresAt` TTL (`DEMO_ACCOUNT_TTL_HOURS`, default `72`).
- Demo accounts (`isDemoData: true`, `demoSeedBatchId`, or `demo.*`) are unconditionally blocked from authenticating in `NODE_ENV=production` (`403 DEMO_ACCOUNT_FORBIDDEN`).
- Before sharing or retiring staging, disable/expire/rotate unused demo accounts (which also increments `tokenVersion` to immediately revoke active JWTs):
  ```bash
  npm run demo:status --prefix backend
  npm run demo:disable --prefix backend
  npm run demo:expire --prefix backend
  # Rotate via DEMO_NEW_PASSWORD in secret-manager/env:
  npm run demo:rotate --prefix backend -- --email=demo.owner@medifind.example
  ```

### Automated Secret Scanning
- Run `npm run secret:scan` (at repo root) before commits/deploys; `.githooks/pre-commit` and `.github/workflows/secret-scan.yml` scan staged/tracked files for credentials, URIs, tokens, and legacy default secrets.
- Activate the local pre-commit hook once with `npm run hooks:install` (also runs automatically on `npm install` via `prepare`).

### Coordinated Git History Cleanup (Repository Owner Only)
If legacy demo passwords or development JWT strings in earlier commits must be purged from shared Git history:
1. Coordinate a freeze window with all collaborators and take a mirror backup of the repository.
2. Create an untracked local `replacements.txt` file outside the repository mapping each retired string (`<old_string>==>[REDACTED_LEGACY_CREDENTIAL]`) and run `git filter-repo --replace-text replacements.txt`.
3. Force-push rewritten branches with collaborator re-cloning, then shred/delete `replacements.txt` and ensure all affected secrets remain rotated/blocklisted.
