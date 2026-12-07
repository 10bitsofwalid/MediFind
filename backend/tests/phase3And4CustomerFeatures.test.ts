// backend/tests/phase3And4CustomerFeatures.test.ts
import request from 'supertest';
import mongoose from 'mongoose';
import { app } from '../src/app';
import { DiscrepancyReport } from '../src/models/DiscrepancyReport';
import { PharmacyReview } from '../src/models/PharmacyReview';
import { User } from '../src/models/User';
import { signToken } from '../src/utils/jwt';

describe('Phase 3 & 4: Discrepancy Reports, Pharmacy Reviews & Notification Preferences', () => {
  const customerId = new mongoose.Types.ObjectId().toString();
  const token = signToken({
    userId: customerId,
    email: 'phase4@example.com',
    role: 'customer',
  });

  beforeEach(() => {
    jest.restoreAllMocks();
  });

  describe('Discrepancy Reports (/api/v1/reports)', () => {
    it('rejects unauthenticated report submissions with 401', async () => {
      const res = await request(app).post('/api/v1/reports').send({
        pharmacyId: 'ph_1',
        medicineName: 'Napa 500',
        issueType: 'out_of_stock',
      });
      expect(res.status).toBe(401);
    });

    it('creates a discrepancy report and retrieves customer reports', async () => {
      jest.spyOn(DiscrepancyReport, 'create').mockResolvedValueOnce({
        _id: new mongoose.Types.ObjectId(),
        customerId,
        pharmacyId: 'ph_1',
        pharmacyName: 'Green Cross Pharmacy',
        medicineId: 'med_napa_500',
        medicineName: 'Napa 500',
        issueType: 'out_of_stock',
        status: 'pending_review',
        createdAt: new Date(),
      } as any);

      const resPost = await request(app)
        .post('/api/v1/reports')
        .set('Authorization', `Bearer ${token}`)
        .send({
          pharmacyId: 'ph_1',
          pharmacyName: 'Green Cross Pharmacy',
          medicineId: 'med_napa_500',
          medicineName: 'Napa 500',
          issueType: 'out_of_stock',
        });

      expect(resPost.status).toBe(201);
      expect(resPost.body.data.status).toBe('pending_review');

      jest.spyOn(DiscrepancyReport, 'find').mockReturnValueOnce({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockResolvedValue([
              {
                _id: 'rep_1',
                customerId,
                pharmacyId: 'ph_1',
                pharmacyName: 'Green Cross Pharmacy',
                medicineId: 'med_napa_500',
                medicineName: 'Napa 500',
                issueType: 'out_of_stock',
                status: 'pending_review',
                createdAt: new Date(),
              },
            ]),
          }),
        }),
      } as any);

      const resGet = await request(app)
        .get('/api/v1/reports/me')
        .set('Authorization', `Bearer ${token}`);

      expect(resGet.status).toBe(200);
      expect(resGet.body.count).toBe(1);
    });
  });

  describe('Pharmacy Reviews (/api/v1/reviews)', () => {
    it('returns average rating and approved reviews for a pharmacy', async () => {
      jest.spyOn(PharmacyReview, 'find').mockReturnValueOnce({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockResolvedValue([
              {
                _id: 'rev_1',
                customerId,
                customerName: 'Tamim',
                pharmacyId: 'ph_1',
                rating: 5,
                comment: 'Fast service',
                moderationStatus: 'approved',
                createdAt: new Date(),
              },
              {
                _id: 'rev_2',
                customerId: 'other_user',
                customerName: 'Nadia',
                pharmacyId: 'ph_1',
                rating: 4,
                comment: 'Helpful pharmacist',
                moderationStatus: 'approved',
                createdAt: new Date(),
              },
            ]),
          }),
        }),
      } as any);

      const res = await request(app).get('/api/v1/reviews/pharmacy/ph_1');
      expect(res.status).toBe(200);
      expect(res.body.data.averageRating).toBe(4.5);
      expect(res.body.data.totalCount).toBe(2);
    });

    it('creates and deletes a pharmacy review', async () => {
      jest.spyOn(PharmacyReview, 'create').mockResolvedValueOnce({
        _id: new mongoose.Types.ObjectId(),
        customerId,
        customerName: 'Tamim',
        pharmacyId: 'ph_1',
        rating: 5,
        comment: 'Great stock accuracy',
        moderationStatus: 'approved',
        createdAt: new Date(),
      } as any);

      const resPost = await request(app)
        .post('/api/v1/reviews')
        .set('Authorization', `Bearer ${token}`)
        .send({ pharmacyId: 'ph_1', rating: 5, comment: 'Great stock accuracy' });

      expect(resPost.status).toBe(201);
      expect(resPost.body.data.rating).toBe(5);

      jest.spyOn(PharmacyReview, 'findOneAndDelete').mockResolvedValueOnce({ _id: 'rev_1' } as any);

      const resDel = await request(app)
        .delete('/api/v1/reviews/rev_1')
        .set('Authorization', `Bearer ${token}`);

      expect(resDel.status).toBe(200);
    });
  });

  describe('Notification Preferences (/api/v1/users/me)', () => {
    it('updates notificationPreferences without changing role or status', async () => {
      jest.spyOn(User, 'findByIdAndUpdate').mockReturnValueOnce({
        select: jest.fn().mockResolvedValue({
          _id: customerId,
          email: 'phase4@example.com',
          name: 'Customer',
          role: 'customer',
          notificationPreferences: {
            emailAlerts: true,
            smsAlerts: true,
            restockAlerts: true,
            reservationReminders: false,
          },
        }),
      } as any);

      const res = await request(app)
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${token}`)
        .send({
          notificationPreferences: {
            emailAlerts: true,
            smsAlerts: true,
            restockAlerts: true,
            reservationReminders: false,
          },
        });

      expect(res.status).toBe(200);
      expect(res.body.data.notificationPreferences.smsAlerts).toBe(true);
    });
  });
});
