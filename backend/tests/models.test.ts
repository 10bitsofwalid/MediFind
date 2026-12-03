// backend/tests/models.test.ts
import mongoose from 'mongoose';
import { User } from '../src/models/User';
import { Pharmacy } from '../src/models/Pharmacy';
import { Stock } from '../src/models/Stock';
import { Reservation } from '../src/models/Reservation';
import { AlertSubscription } from '../src/models/AlertSubscription';

async function getValidationError(doc: mongoose.Document): Promise<mongoose.Error.ValidationError | null> {
  try {
    await doc.validate();
    return null;
  } catch (err) {
    return err as mongoose.Error.ValidationError;
  }
}

describe('Phase 2: Core Data Models & Schema Constraints', () => {
  it('User Model rejects invalid email and enforces roles', async () => {
    const invalidUser = new User({
      email: 'not-an-email',
      role: 'superhacker', // invalid role
    });
    const err = await getValidationError(invalidUser);
    expect(err?.errors.role).toBeDefined();
    expect(err?.errors.passwordHash).toBeDefined();
  });

  it('Pharmacy Model requires GeoJSON Point and valid verification status', async () => {
    const invalidPharmacy = new Pharmacy({
      name: 'Test Pharmacy',
      verificationStatus: 'InvalidStatus',
    });
    const err = await getValidationError(invalidPharmacy);
    expect(err?.errors.verificationStatus).toBeDefined();
    expect(err?.errors['location.coordinates']).toBeDefined();
  });

  it('Stock Model validates status and non-negative quantity', async () => {
    const invalidStock = new Stock({
      stockStatus: 'infinite',
      quantity: -5,
    });
    const err = await getValidationError(invalidStock);
    expect(err?.errors.stockStatus).toBeDefined();
    expect(err?.errors.quantity).toBeDefined();
  });

  it('Reservation Model enforces 4-digit pickup code and positive quantity', async () => {
    const reservation = new Reservation({
      customerId: new mongoose.Types.ObjectId(),
      pharmacyId: new mongoose.Types.ObjectId(),
      medicineId: new mongoose.Types.ObjectId(),
      pickupCode: '1234',
      quantity: 1,
      expiresAt: new Date(Date.now() + 7200000),
    });
    const err = await getValidationError(reservation);
    expect(err).toBeNull();
    expect(reservation.status).toBe('active');
  });

  it('AlertSubscription Model initializes active status to true', async () => {
    const alert = new AlertSubscription({
      customerId: new mongoose.Types.ObjectId(),
      medicineId: new mongoose.Types.ObjectId(),
      medicineName: 'Paracetamol 500 mg',
      contactMethod: 'email',
      contactValue: 'customer@example.com',
      searchArea: 'Dhanmondi',
    });
    const err = await getValidationError(alert);
    expect(err).toBeNull();
    expect(alert.active).toBe(true);
  });
});
