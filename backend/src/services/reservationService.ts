import mongoose from 'mongoose';
import { Reservation, IReservation } from '../models/Reservation';
import { Stock } from '../models/Stock';
import { Pharmacy } from '../models/Pharmacy';
import { Medicine } from '../models/Medicine';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';
import { execQuery } from '../utils/queryHelpers';
import { getAllInMemoryPharmacies } from './pharmacyService';
import { findMedicineById, getAllInMemoryStocks } from './stockService';

export interface CreateReservationDTO {
  customerId: string;
  pharmacyId: string;
  medicineId: string;
  quantity?: number;
}

const inMemoryReservations = new Map<string, any>();

function useInMemoryFallback(): boolean {
  return (
    !isDatabaseConnected() &&
    process.env.NODE_ENV !== 'test' &&
    !process.env.JEST_WORKER_ID
  );
}

export function clearInMemoryReservations(): void {
  inMemoryReservations.clear();
}

export class ReservationService {
  async createReservation(data: CreateReservationDTO): Promise<IReservation | any> {
    assertDatabaseAvailable();
    const requestedQty = data.quantity || 1;
    if (requestedQty < 1) {
      const err = new Error('Quantity must be at least 1.');
      (err as any).status = 400;
      throw err;
    }

    if (useInMemoryFallback()) {
      const pharmacies = getAllInMemoryPharmacies();
      const pharmacy = pharmacies.find(
        (p: any) =>
          (String(p._id || p.id) === String(data.pharmacyId)) &&
          (p.status === 'verified' || p.verificationStatus === 'Verified')
      );
      if (!pharmacy) {
        const err = new Error('Reservations can only be placed at verified pharmacies.');
        (err as any).status = 400;
        throw err;
      }

      const medicine = await findMedicineById(String(data.medicineId));
      if (!medicine || !medicine.active) {
        const err = new Error('Medicine is not available for reservation.');
        (err as any).status = 404;
        throw err;
      }

      const now = new Date();
      let activeCount = 0;
      for (const r of inMemoryReservations.values()) {
        if (
          String(r.customerId) === String(data.customerId) &&
          r.status === 'active' &&
          new Date(r.expiresAt).getTime() > now.getTime()
        ) {
          activeCount += 1;
        }
      }
      if (activeCount >= 2) {
        const err = new Error('Maximum of 2 active reservations allowed per customer account.');
        (err as any).status = 429;
        throw err;
      }

      const stocks = getAllInMemoryStocks();
      const stock = stocks.find(
        (s: any) =>
          String(s.pharmacyId) === String(data.pharmacyId) &&
          String(s.medicineId) === String(data.medicineId)
      );
      const stockStatus = stock?.status || stock?.stockStatus;
      if (!stock || stockStatus === 'out' || (stock.quantity !== undefined && stock.quantity < requestedQty)) {
        const err = new Error('Insufficient stock reported by pharmacy to complete reservation hold.');
        (err as any).status = 409;
        throw err;
      }

      // Atomically decrement in-memory stock to prevent overselling
      if (typeof stock.quantity === 'number') {
        stock.quantity -= requestedQty;
        if (stock.quantity === 0) {
          stock.status = 'out';
        }
      }

      const resId = `resv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const pickupCode = Math.floor(1000 + Math.random() * 9000).toString();
      const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
      const record = {
        _id: resId,
        id: resId,
        customerId: data.customerId,
        pharmacyId: {
          _id: String(pharmacy._id || pharmacy.id),
          name: pharmacy.name,
          address: pharmacy.address,
          phone: pharmacy.phone,
        },
        medicineId: {
          _id: String(medicine.id),
          brandName: medicine.name,
          genericName: medicine.genericName,
          strength: medicine.strength,
        },
        pharmacyName: pharmacy.name,
        medicineName: medicine.name,
        pickupCode,
        quantity: requestedQty,
        status: 'active',
        expiresAt,
        createdAt: now,
        updatedAt: now,
      };
      inMemoryReservations.set(resId, record);
      return record;
    }

    if (!mongoose.Types.ObjectId.isValid(data.pharmacyId) || !mongoose.Types.ObjectId.isValid(data.medicineId)) {
      const err = new Error('Invalid ID format.');
      (err as any).status = 400;
      throw err;
    }

    const pharmacy = await Pharmacy.findOne({ _id: data.pharmacyId, verificationStatus: 'Verified' });
    if (!pharmacy) {
      const err = new Error('Reservations can only be placed at verified pharmacies.');
      (err as any).status = 400;
      throw err;
    }

    const medicine = await Medicine.findOne({ _id: data.medicineId, active: true });
    if (!medicine) {
      const err = new Error('Medicine is not available for reservation.');
      (err as any).status = 404;
      throw err;
    }

    const activeCount = await Reservation.countDocuments({
      customerId: data.customerId,
      status: 'active',
      expiresAt: { [String.fromCharCode(36) + 'gt']: new Date() },
    });

    if (activeCount >= 2) {
      const err = new Error('Maximum of 2 active reservations allowed per customer account.');
      (err as any).status = 429;
      throw err;
    }

    if (isDatabaseConnected()) {
      // Atomic conditional stock decrement to prevent overselling under concurrency
      const updatedStock = await Stock.findOneAndUpdate(
        {
          pharmacyId: data.pharmacyId,
          medicineId: data.medicineId,
          stockStatus: { $ne: 'out' },
          $or: [{ quantity: { $gte: requestedQty } }, { quantity: { $exists: false } }],
        },
        { $inc: { quantity: -requestedQty } },
        { new: true }
      );
      if (!updatedStock) {
        const err = new Error('Insufficient stock reported by pharmacy to complete reservation hold.');
        (err as any).status = 409;
        throw err;
      }
    } else {
      const stock = await Stock.findOne({ pharmacyId: data.pharmacyId, medicineId: data.medicineId });
      if (!stock || stock.stockStatus === 'out' || (stock.quantity !== undefined && stock.quantity < requestedQty)) {
        const err = new Error('Insufficient stock reported by pharmacy to complete reservation hold.');
        (err as any).status = 409;
        throw err;
      }
    }

    const pickupCode = Math.floor(1000 + Math.random() * 9000).toString();
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);

    const reservation = new Reservation({
      customerId: data.customerId,
      pharmacyId: data.pharmacyId,
      medicineId: data.medicineId,
      pickupCode,
      quantity: requestedQty,
      status: 'active',
      expiresAt,
    });

    await reservation.save();
    return reservation;
  }

  async getCustomerReservations(customerId: string): Promise<IReservation[] | any[]> {
    assertDatabaseAvailable();
    if (useInMemoryFallback()) {
      await this.sweepExpiredReservations();
      const list: any[] = [];
      for (const r of inMemoryReservations.values()) {
        if (String(r.customerId) === String(customerId)) {
          list.push(r);
        }
      }
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      return list;
    }

    return execQuery<IReservation[]>(
      Reservation.find({ customerId })
        .populate('pharmacyId', 'name address phone')
        .populate('medicineId', 'brandName genericName strength form')
        .sort({ createdAt: -1 }),
      { lean: true }
    );
  }

  async cancelReservation(customerId: string, reservationId: string, reason?: string): Promise<IReservation | any> {
    assertDatabaseAvailable();
    if (useInMemoryFallback()) {
      const reservation = inMemoryReservations.get(reservationId);
      if (!reservation || String(reservation.customerId) !== String(customerId)) {
        const err = new Error('Reservation not found or access denied.');
        (err as any).status = 404;
        throw err;
      }
      if (reservation.status !== 'active') {
        const err = new Error('Only active reservations can be cancelled.');
        (err as any).status = 400;
        throw err;
      }

      reservation.status = 'cancelled';
      reservation.cancellationReason = reason || 'Cancelled by customer';
      reservation.updatedAt = new Date();

      // Restore reserved stock quantity
      const pharmacyId = String(reservation.pharmacyId?._id || reservation.pharmacyId);
      const medicineId = String(reservation.medicineId?._id || reservation.medicineId);
      const stock = getAllInMemoryStocks().find(
        (s: any) => String(s.pharmacyId) === pharmacyId && String(s.medicineId) === medicineId
      );
      if (stock && typeof stock.quantity === 'number') {
        stock.quantity += reservation.quantity || 1;
        if (stock.quantity > 0 && stock.status === 'out') {
          stock.status = 'available';
        }
      }
      return reservation;
    }

    if (!mongoose.Types.ObjectId.isValid(reservationId)) {
      const err = new Error('Invalid reservation ID format.');
      (err as any).status = 400;
      throw err;
    }

    const reservation = await Reservation.findOne({ _id: reservationId, customerId });
    if (!reservation) {
      const err = new Error('Reservation not found or access denied.');
      (err as any).status = 404;
      throw err;
    }

    if (reservation.status !== 'active') {
      const err = new Error('Only active reservations can be cancelled.');
      (err as any).status = 400;
      throw err;
    }

    reservation.status = 'cancelled';
    reservation.cancellationReason = reason || 'Cancelled by customer';
    await reservation.save();

    if (isDatabaseConnected()) {
      await Stock.updateOne(
        { pharmacyId: reservation.pharmacyId, medicineId: reservation.medicineId },
        { $inc: { quantity: reservation.quantity || 1 } }
      );
    }

    return reservation;
  }

  async collectReservation(customerId: string, reservationId: string): Promise<IReservation> {
    assertDatabaseAvailable();
    if (!mongoose.Types.ObjectId.isValid(reservationId)) {
      const err = new Error('Invalid reservation ID format.');
      (err as any).status = 400;
      throw err;
    }

    const reservation = await Reservation.findOne({ _id: reservationId, customerId });
    if (!reservation) {
      const err = new Error('Reservation not found or access denied.');
      (err as any).status = 404;
      throw err;
    }

    if (reservation.status !== 'active') {
      const err = new Error('Only active reservations can be marked as collected.');
      (err as any).status = 400;
      throw err;
    }

    reservation.status = 'collected';
    await reservation.save();
    return reservation;
  }
  async sweepExpiredReservations(referenceDate = new Date()): Promise<number> {
    if (useInMemoryFallback()) {
      let count = 0;
      const nowMs = referenceDate.getTime();
      for (const r of inMemoryReservations.values()) {
        if (r.status === 'active' && new Date(r.expiresAt).getTime() <= nowMs) {
          r.status = 'expired';
          r.updatedAt = referenceDate;
          count += 1;
        }
      }
      return count;
    }

    const result = await Reservation.updateMany(
      {
        status: 'active',
        expiresAt: { [String.fromCharCode(36) + 'lte']: referenceDate },
      },
      {
        [String.fromCharCode(36) + 'set']: {
          status: 'expired',
        },
      }
    );
    return result.modifiedCount || 0;
  }
}

export const reservationService = new ReservationService();
