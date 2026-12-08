// backend/tests/pharmacyCustomerIntegration.test.ts
import request from 'supertest';
import mongoose from 'mongoose';
import serverApp from '../src/server';
import { getPharmacyOpenState } from '../src/utils/operatingHours';
import {
  clearInMemoryPharmacyStore,
  seedPharmacy,
  updatePharmacyVerificationStatusInStore,
} from '../src/services/pharmacyService';
import {
  clearInMemoryStockStore,
  seedStockItem,
} from '../src/services/stockService';
import {
  clearInMemoryStockReports,
  submitStockReport,
  getOwnerStockReports,
} from '../src/services/stockReportService';
import { searchNearbyAvailability } from '../src/services/availabilityService';
import { setQualityThresholds, resetSystemSettingsStore } from '../src/services/systemSettingService';
import { Reservation } from '../src/models/Reservation';
import { Pharmacy } from '../src/models/Pharmacy';
import { Stock } from '../src/models/Stock';
import { signToken } from '../src/utils/jwt';

describe('Pharmacy Operations <-> Customer Side Integration', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    clearInMemoryPharmacyStore();
    clearInMemoryStockStore();
    clearInMemoryStockReports();
    resetSystemSettingsStore();
  });

  describe('1. Operating Hours Synchronization', () => {
    it('evaluates WeeklyHours (isOpen, openTime, closeTime, is24Hours) accurately', () => {
      const mondayNoon = new Date(2026, 11, 7, 12, 0, 0); // Mon Dec 7 2026 12:00
      const mondayLate = new Date(2026, 11, 7, 23, 30, 0); // Mon Dec 7 2026 23:30

      const weeklyHours = {
        monday: { isOpen: true, openTime: '09:00', closeTime: '22:00', is24Hours: false },
        tuesday: { isOpen: false, openTime: '09:00', closeTime: '22:00', is24Hours: false },
        wednesday: { isOpen: true, openTime: '00:00', closeTime: '23:59', is24Hours: true },
      };

      const noonState = getPharmacyOpenState(weeklyHours, mondayNoon);
      expect(noonState.isOpen).toBe(true);
      expect(noonState.hoursText).toBe('09:00 - 22:00');

      const lateState = getPharmacyOpenState(weeklyHours, mondayLate);
      expect(lateState.isOpen).toBe(false);

      const tuesdayNoon = new Date(2026, 11, 8, 12, 0, 0);
      const closedDayState = getPharmacyOpenState(weeklyHours, tuesdayNoon);
      expect(closedDayState.isOpen).toBe(false);
      expect(closedDayState.hoursText).toBe('Closed today');

      const wednesdayLate = new Date(2026, 11, 9, 2, 15, 0);
      const twentyFourHrState = getPharmacyOpenState(weeklyHours, wednesdayLate);
      expect(twentyFourHrState.isOpen).toBe(true);
    });

    it('evaluates formatted openingHours strings instead of always returning open', () => {
      const mondayLate = new Date(2026, 11, 7, 23, 30, 0);
      const scheduleStr = 'Mon-Thu: 08:00 - 21:00; Fri: Closed';

      const monLate = getPharmacyOpenState(scheduleStr, mondayLate);
      expect(monLate.isOpen).toBe(false);

      const mondayAfternoon = new Date(2026, 11, 7, 14, 0, 0);
      const monAfternoon = getPharmacyOpenState(scheduleStr, mondayAfternoon);
      expect(monAfternoon.isOpen).toBe(true);
      expect(monAfternoon.hoursText).toBe('08:00 - 21:00');

      const fridayAfternoon = new Date(2026, 11, 11, 14, 0, 0);
      const friState = getPharmacyOpenState(scheduleStr, fridayAfternoon);
      expect(friState.isOpen).toBe(false);
      expect(friState.hoursText).toBe('Closed today');
    });
  });

  describe('2. Admin Suspension <-> Customer Discovery Sync', () => {
    it('excludes suspended pharmacies immediately from customer availability search', async () => {
      const ownerId = 'owner_sync_1';
      const pharmacy = await seedPharmacy({
        _id: 'pharm_sync_1',
        ownerId,
        name: 'SyncCare Pharmacy',
        status: 'verified',
        latitude: 23.7465,
        longitude: 90.376,
      });

      await seedStockItem({
        pharmacyId: String(pharmacy._id),
        medicineId: 'med_paracetamol_500',
        status: 'available',
        quantity: 20,
        price: 120,
      });

      const beforeSuspend = await searchNearbyAvailability({
        query: 'Napa Extra',
        lat: 23.7465,
        lng: 90.376,
        radiusKm: 10,
      });
      const foundBefore = beforeSuspend.results.find((r) => r.pharmacyId === 'pharm_sync_1');
      expect(foundBefore).toBeDefined();
      expect(foundBefore?.price).toBe(120);

      await updatePharmacyVerificationStatusInStore(
        'pharm_sync_1',
        'suspended',
        'Compliance audit pending'
      );

      const afterSuspend = await searchNearbyAvailability({
        query: 'Napa Extra',
        lat: 23.7465,
        lng: 90.376,
        radiusKm: 10,
      });
      const foundAfter = afterSuspend.results.find((r) => r.pharmacyId === 'pharm_sync_1');
      expect(foundAfter).toBeUndefined();
    });
  });

  describe('3. Customer Discrepancy Reports <-> Pharmacy Attention & Thresholds', () => {
    it('flags stock unverified when open reports reach threshold and hides reporterEmail from owner', async () => {
      const ownerId = 'owner_rep_1';
      await seedPharmacy({
        _id: 'pharm_rep_1',
        ownerId,
        name: 'ReportWatch Pharmacy',
        status: 'verified',
      });
      await seedStockItem({
        stockId: 'stk_rep_1',
        pharmacyId: 'pharm_rep_1',
        medicineId: 'med_001',
        status: 'available',
        quantity: 15,
      });

      await setQualityThresholds({ staleThresholdHours: 24, unverifiedReportThreshold: 2 });

      const first = await submitStockReport({
        pharmacyId: 'pharm_rep_1',
        pharmacyName: 'ReportWatch Pharmacy',
        medicineId: 'med_001',
        medicineName: 'Napa Extra 500 mg',
        issueType: 'out_of_stock',
        reportedStatus: 'out',
        reporterEmail: 'patient1@example.com',
      });
      expect(first.flaggedUnverified).toBe(false);

      // Duplicate within 24h from same reporter is blocked
      await expect(
        submitStockReport({
          pharmacyId: 'pharm_rep_1',
          medicineId: 'med_001',
          medicineName: 'Napa Extra 500 mg',
          issueType: 'out_of_stock',
          reporterEmail: 'patient1@example.com',
        })
      ).rejects.toThrow(/already reported/i);

      const second = await submitStockReport({
        pharmacyId: 'pharm_rep_1',
        pharmacyName: 'ReportWatch Pharmacy',
        medicineId: 'med_001',
        medicineName: 'Napa Extra 500 mg',
        issueType: 'out_of_stock',
        reportedStatus: 'out',
        reporterEmail: 'patient2@example.com',
      });
      expect(second.flaggedUnverified).toBe(true);

      const ownerReports = await getOwnerStockReports(ownerId);
      expect(ownerReports.length).toBe(2);
      expect((ownerReports[0] as any).reporterEmail).toBeUndefined();
    });
  });

  describe('4. Owner Reservation Queue Counter Endpoints', () => {
    it('allows verified owner to confirm, verify 4-digit pickup code on collect, and reject invalid pickup codes', async () => {
      const ownerId = 'owner_resv_1';
      const pharmacyId = new mongoose.Types.ObjectId().toString();
      const reservationId = new mongoose.Types.ObjectId().toString();
      const medicineId = new mongoose.Types.ObjectId().toString();

      await seedPharmacy({
        _id: pharmacyId,
        ownerId,
        name: 'CounterReady Pharmacy',
        status: 'verified',
      });

      const ownerToken = signToken({
        userId: ownerId,
        email: 'owner@counterready.test',
        role: 'PHARMACY',
      });

      const mockReservationDoc: any = {
        _id: reservationId,
        pharmacyId,
        medicineId,
        customerId: new mongoose.Types.ObjectId().toString(),
        customerName: 'Nadia Rahman',
        pickupCode: '4729',
        quantity: 2,
        status: 'active',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        createdAt: new Date(),
        save: jest.fn().mockImplementation(async function (this: any) {
          return this;
        }),
      };

      jest.spyOn(Pharmacy, 'findOne').mockResolvedValue(null as any);
      jest.spyOn(Reservation, 'findOne').mockResolvedValue(mockReservationDoc);
      jest.spyOn(Reservation, 'findById').mockReturnValue({
        populate: jest.fn().mockReturnValue({
          populate: jest.fn().mockReturnValue({
            lean: jest.fn().mockImplementation(async () => ({ ...mockReservationDoc })),
          }),
        }),
      } as any);
      jest.spyOn(Stock, 'findOne').mockResolvedValue(null as any);

      // Confirm ready for pickup
      const confirmRes = await request(serverApp)
        .post(`/api/owner/reservations/${reservationId}/confirm`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(confirmRes.status).toBe(200);
      expect(confirmRes.body.data.status).toBe('confirmed');
      expect(mockReservationDoc.confirmedAt).toBeDefined();

      // Reject mismatched 4-digit pickup code
      const badCodeRes = await request(serverApp)
        .post(`/api/owner/reservations/${reservationId}/collect`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ pickupCode: '9999' });
      expect(badCodeRes.status).toBe(422);
      expect(badCodeRes.body.error.code).toBe('INVALID_PICKUP_CODE');

      // Collect with matching 4-digit code
      const collectRes = await request(serverApp)
        .post(`/api/owner/reservations/${reservationId}/collect`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ pickupCode: '4729' });
      expect(collectRes.status).toBe(200);
      expect(collectRes.body.data.status).toBe('collected');
      expect(mockReservationDoc.status).toBe('collected');
    });
  });
});
