// backend/tests/phase2CustomerFeatures.test.ts
import request from 'supertest';
import mongoose from 'mongoose';
import { app } from '../src/app';
import { SavedMedicine } from '../src/models/SavedMedicine';
import { SearchHistory } from '../src/models/SearchHistory';
import { signToken } from '../src/utils/jwt';

describe('Phase 2: Saved Medicines & Search History APIs', () => {
  const customerId = new mongoose.Types.ObjectId().toString();
  const token = signToken({
    userId: customerId,
    email: 'customer.phase2@example.com',
    role: 'customer',
  });

  beforeEach(() => {
    jest.restoreAllMocks();
  });

  describe('Saved Medicines (/api/v1/saved-medicines)', () => {
    it('rejects unauthenticated requests with 401', async () => {
      const res = await request(app).get('/api/v1/saved-medicines');
      expect(res.status).toBe(401);
    });

    it('saves a medicine and prevents duplicate saved entries with 409', async () => {
      jest.spyOn(SavedMedicine, 'findOne').mockReturnValueOnce({
        lean: jest.fn().mockResolvedValue(null),
      } as any);
      jest.spyOn(SavedMedicine, 'create').mockResolvedValueOnce({
        _id: new mongoose.Types.ObjectId(),
        customerId,
        medicineId: 'med_napa_500',
        medicineName: 'Napa 500',
        genericName: 'Paracetamol',
        strength: '500 mg',
        form: 'Tablet',
        createdAt: new Date(),
      } as any);

      const res1 = await request(app)
        .post('/api/v1/saved-medicines')
        .set('Authorization', `Bearer ${token}`)
        .send({
          medicineId: 'med_napa_500',
          medicineName: 'Napa 500',
          genericName: 'Paracetamol',
          strength: '500 mg',
          form: 'Tablet',
        });

      expect(res1.status).toBe(201);
      expect(res1.body.success).toBe(true);
      expect(res1.body.data.medicineId).toBe('med_napa_500');

      jest.spyOn(SavedMedicine, 'findOne').mockReturnValueOnce({
        lean: jest.fn().mockResolvedValue({ customerId, medicineId: 'med_napa_500' }),
      } as any);

      const resDup = await request(app)
        .post('/api/v1/saved-medicines')
        .set('Authorization', `Bearer ${token}`)
        .send({
          medicineId: 'med_napa_500',
          medicineName: 'Napa 500',
        });

      expect(resDup.status).toBe(409);
      expect(resDup.body.error.code).toBe('DUPLICATE_SAVED_MEDICINE');
    });

    it('removes a saved medicine', async () => {
      jest.spyOn(SavedMedicine, 'findOneAndDelete').mockResolvedValueOnce({
        _id: 'sav_1',
        customerId,
        medicineId: 'med_napa_500',
      } as any);

      const res = await request(app)
        .delete('/api/v1/saved-medicines/med_napa_500')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  describe('Search History (/api/v1/search-history)', () => {
    it('records search query and clears history', async () => {
      jest.spyOn(SearchHistory, 'findOne').mockResolvedValueOnce(null);
      jest.spyOn(SearchHistory, 'create').mockResolvedValueOnce({
        _id: new mongoose.Types.ObjectId(),
        customerId,
        query: 'Paracetamol 500 mg',
        area: 'Dhanmondi',
        medicineId: 'med_napa_500',
        searchedAt: new Date(),
      } as any);

      const resPost = await request(app)
        .post('/api/v1/search-history')
        .set('Authorization', `Bearer ${token}`)
        .send({
          query: 'Paracetamol 500 mg',
          area: 'Dhanmondi',
          medicineId: 'med_napa_500',
        });

      expect(resPost.status).toBe(201);
      expect(resPost.body.data.query).toBe('Paracetamol 500 mg');

      jest.spyOn(SearchHistory, 'deleteMany').mockResolvedValueOnce({ deletedCount: 1 } as any);

      const resClear = await request(app)
        .delete('/api/v1/search-history')
        .set('Authorization', `Bearer ${token}`);

      expect(resClear.status).toBe(200);
      expect(resClear.body.success).toBe(true);
    });
  });
});
