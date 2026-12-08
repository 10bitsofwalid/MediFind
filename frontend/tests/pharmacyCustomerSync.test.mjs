// frontend/tests/pharmacyCustomerSync.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

function createSyncedMockStore() {
  const reservations = [];
  const stocks = new Map();
  const reports = [];

  return {
    seedStock(pharmacyId, item) {
      const list = stocks.get(pharmacyId) || [];
      list.push({ ...item });
      stocks.set(pharmacyId, list);
    },
    getStock(pharmacyId) {
      return stocks.get(pharmacyId) || [];
    },
    createCustomerReservation({ pharmacyId, medicineId, medicineName, quantity, customerName }) {
      const pickupCode = '4821';
      const now = new Date();
      const record = {
        id: `resv_${Date.now()}_${reservations.length}`,
        pharmacyId,
        medicineId,
        medicineName,
        quantity,
        customerName,
        pickupCode,
        status: 'pending',
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString(),
      };
      reservations.unshift(record);
      return record;
    },
    ownerConfirmHold(pharmacyId, reservationId) {
      const rec = reservations.find((r) => r.id === reservationId && r.pharmacyId === pharmacyId);
      if (!rec) throw new Error('Hold not found');
      rec.status = 'ready_for_pickup';
      rec.confirmedAt = new Date().toISOString();
      return rec;
    },
    ownerCollectHold(pharmacyId, reservationId, pickupCode) {
      const rec = reservations.find((r) => r.id === reservationId && r.pharmacyId === pharmacyId);
      if (!rec) throw new Error('Hold not found');
      if (pickupCode !== rec.pickupCode) {
        throw new Error('Pickup verification code does not match');
      }
      rec.status = 'completed';
      rec.collectedAt = new Date().toISOString();

      const inv = stocks.get(pharmacyId) || [];
      for (const s of inv) {
        if (s.medicineId === rec.medicineId && typeof s.quantity === 'number') {
          s.quantity = Math.max(0, s.quantity - rec.quantity);
          if (s.quantity === 0) s.status = 'out';
        }
      }
      return rec;
    },
    submitDiscrepancyReport({ pharmacyId, medicineId, issueType, threshold = 2 }) {
      reports.push({ pharmacyId, medicineId, issueType, status: 'pending_review' });
      const count = reports.filter(
        (r) => r.pharmacyId === pharmacyId && r.medicineId === medicineId && r.status === 'pending_review'
      ).length;
      if (count >= threshold) {
        const inv = stocks.get(pharmacyId) || [];
        for (const s of inv) {
          if (s.medicineId === medicineId) s.status = 'unverified';
        }
        return { flaggedUnverified: true };
      }
      return { flaggedUnverified: false };
    },
  };
}

describe('Pharmacy Operations <-> Customer Side Synchronization', () => {
  it('syncs customer hold -> owner confirm Ready for Pickup -> pickup code verification & stock deduction', () => {
    const store = createSyncedMockStore();
    store.seedStock('pharma-1', {
      medicineId: 'med-paracetamol-500',
      medicineName: 'Paracetamol 500 mg tablet',
      status: 'available',
      quantity: 3,
      price: 25,
    });

    const hold = store.createCustomerReservation({
      pharmacyId: 'pharma-1',
      medicineId: 'med-paracetamol-500',
      medicineName: 'Paracetamol 500 mg tablet',
      quantity: 3,
      customerName: 'Nadia Rahman',
    });
    assert.equal(hold.status, 'pending');

    const confirmed = store.ownerConfirmHold('pharma-1', hold.id);
    assert.equal(confirmed.status, 'ready_for_pickup');
    assert.ok(confirmed.confirmedAt);

    assert.throws(
      () => store.ownerCollectHold('pharma-1', hold.id, '0000'),
      /does not match/i
    );

    const collected = store.ownerCollectHold('pharma-1', hold.id, hold.pickupCode);
    assert.equal(collected.status, 'completed');

    const [updatedStock] = store.getStock('pharma-1');
    assert.equal(updatedStock.quantity, 0);
    assert.equal(updatedStock.status, 'out');
  });

  it('flags pharmacy stock as unverified once customer discrepancy report threshold is met', () => {
    const store = createSyncedMockStore();
    store.seedStock('pharma-2', {
      medicineId: 'med-seclo-20',
      medicineName: 'Seclo 20 mg capsule',
      status: 'available',
      quantity: 10,
    });

    const r1 = store.submitDiscrepancyReport({
      pharmacyId: 'pharma-2',
      medicineId: 'med-seclo-20',
      issueType: 'out_of_stock',
      threshold: 2,
    });
    assert.equal(r1.flaggedUnverified, false);
    assert.equal(store.getStock('pharma-2')[0].status, 'available');

    const r2 = store.submitDiscrepancyReport({
      pharmacyId: 'pharma-2',
      medicineId: 'med-seclo-20',
      issueType: 'out_of_stock',
      threshold: 2,
    });
    assert.equal(r2.flaggedUnverified, true);
    assert.equal(store.getStock('pharma-2')[0].status, 'unverified');
  });
});
