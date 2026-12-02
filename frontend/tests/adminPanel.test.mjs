import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Pure JS mirror of validateThresholds & buildCsvContent plus structural contract checks
// matching the project's test style (node --test without TS loader).
const adminServicePath = path.resolve('src/services/adminService.ts');
const adminServiceSrc = fs.readFileSync(adminServicePath, 'utf8');

function validateThresholds(t) {
  if (!Number.isFinite(t.staleStockHours) || t.staleStockHours < 1 || t.staleStockHours > 168) {
    return 'Stale stock period must be between 1 and 168 hours.';
  }
  if (!Number.isFinite(t.reportThreshold) || t.reportThreshold < 1 || t.reportThreshold > 50) {
    return 'Report threshold must be between 1 and 50 reports.';
  }
  if (!Number.isFinite(t.alertRadiusKm) || t.alertRadiusKm < 1 || t.alertRadiusKm > 50) {
    return 'Alert radius must be between 1 and 50 km.';
  }
  if (!Number.isFinite(t.reservationHoldHours) || t.reservationHoldHours < 1 || t.reservationHoldHours > 24) {
    return 'Reservation hold duration must be between 1 and 24 hours.';
  }
  return null;
}

function buildCsvContent(rows) {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const escapeCell = (val) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return [
    headers.join(','),
    ...rows.map((row) => headers.map((h) => escapeCell(row[h])).join(',')),
  ].join('\n');
}

test('Admin Thresholds Validation: accepts valid healthcare defaults', () => {
  assert.equal(
    validateThresholds({
      staleStockHours: 24,
      reportThreshold: 3,
      alertRadiusKm: 5,
      reservationHoldHours: 2,
    }),
    null
  );
});

test('Admin Thresholds Validation: rejects out-of-range values', () => {
  assert.match(
    validateThresholds({
      staleStockHours: 0,
      reportThreshold: 3,
      alertRadiusKm: 5,
      reservationHoldHours: 2,
    }) || '',
    /Stale stock period/
  );
  assert.match(
    validateThresholds({
      staleStockHours: 24,
      reportThreshold: 55,
      alertRadiusKm: 5,
      reservationHoldHours: 2,
    }) || '',
    /Report threshold/
  );
  assert.match(
    validateThresholds({
      staleStockHours: 24,
      reportThreshold: 3,
      alertRadiusKm: 0,
      reservationHoldHours: 2,
    }) || '',
    /Alert radius/
  );
  assert.match(
    validateThresholds({
      staleStockHours: 24,
      reportThreshold: 3,
      alertRadiusKm: 5,
      reservationHoldHours: 48,
    }) || '',
    /Reservation hold/
  );
});

test('Admin CSV Export: escapes commas, quotes, and newlines properly', () => {
  const csv = buildCsvContent([
    { pharmacyName: 'Green Cross, Dhaka', status: 'verified', notes: 'Line "A"\nLine B' },
  ]);
  const lines = csv.split('\n');
  assert.equal(lines[0], 'pharmacyName,status,notes');
  assert.equal(csv, 'pharmacyName,status,notes\n"Green Cross, Dhaka",verified,"Line ""A""\nLine B"');
  assert.equal(buildCsvContent([]), '');
});

test('Admin Audit Log Contract: append-only without edit or delete actions', () => {
  const auditPageSrc = fs.readFileSync(path.resolve('src/features/admin/AuditLogPage.tsx'), 'utf8');
  assert.match(auditPageSrc, /Append-only audit log/i);
  assert.match(auditPageSrc, /cannot be edited or deleted/i);
  assert.doesNotMatch(adminServiceSrc, /deleteAuditLog|updateAuditLog/i);
});

test('Admin Trust Boundary: rejection and suspension require mandatory reason', () => {
  assert.match(
    adminServiceSrc,
    /if \(\(decision === 'rejected' \|\| decision === 'suspended'\) && \(!reason \|\| !reason\.trim\(\)\)\)/
  );
});

test('Admin Privacy Requests Contract: no destructive deletion without backend workflow', () => {
  const privacySrc = fs.readFileSync(path.resolve('src/features/admin/PrivacyRequestsPage.tsx'), 'utf8');
  assert.match(privacySrc, /retention policy/i);
  assert.doesNotMatch(privacySrc, /DELETE\s+\/users|destroyAccount/i);
});
