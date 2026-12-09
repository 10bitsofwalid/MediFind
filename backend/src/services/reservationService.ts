// backend/src/services/reservationService.ts
import mongoose, { Types } from 'mongoose';
import { Reservation, IReservation } from '../models/Reservation';
import { Stock } from '../models/Stock';
import { StockHistory } from '../models/StockHistory';
import { Pharmacy } from '../models/Pharmacy';
import { Medicine } from '../models/Medicine';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';
import { execQuery } from '../utils/queryHelpers';
import { getAllInMemoryPharmacies, findPharmacyByOwner } from './pharmacyService';
import { findMedicineById, getAllInMemoryStocks, generateHistoryId } from './stockService';
import {
  assertPharmacyOwnership,
  assertPharmacyVerifiedForInventoryWrite,
} from '../auth/ownership';
import { ApplicationError } from '../utils/errors';
import { getQualityThresholds } from './systemSettingService';
import { publishRealtimeEvent } from '../realtime/realtimeService';

async function resolvePharmacyOwnerId(pharmacyId: string): Promise<string | null> {
  if (!pharmacyId) return null;
  if (isDatabaseConnected()) {
    try {
      const ph = await Pharmacy.findById(pharmacyId).select('ownerId').lean();
      if (ph && (ph as any).ownerId) return String((ph as any).ownerId);
    } catch {
      // ignore lookup error
    }
  }
  const mem = getAllInMemoryPharmacies().find(
    (p: any) => String(p._id || p.id) === String(pharmacyId)
  );
  return mem?.ownerId ? String(mem.ownerId) : null;
}

export interface CreateReservationDTO {
  customerId: string;
  pharmacyId: string;
  medicineId: string;
  quantity?: number;
  customerName?: string;
  customerPhone?: string;
  notes?: string;
}

export interface OwnerReservationRecord {
  id: string;
  pharmacyId: string;
  medicineId: string;
  medicineName: string;
  genericName?: string;
  strength?: string;
  form?: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  quantity: number;
  pickupCode: string;
  status: 'active' | 'confirmed' | 'collected' | 'cancelled' | 'expired';
  rawStatus: 'active' | 'collected' | 'cancelled' | 'expired';
  isConfirmed: boolean;
  confirmedAt?: string;
  collectedAt?: string;
  expiresAt: string;
  createdAt: string;
  updatedAt?: string;
  notes?: string;
  cancellationReason?: string;
}

export interface OwnerReservationsResponse {
  reservations: OwnerReservationRecord[];
  summary: {
    total: number;
    active: number;
    pendingConfirmation: number;
    confirmed: number;
    collected: number;
    cancelled: number;
    expired: number;
  };
}

function isConnected(): boolean {
  return isDatabaseConnected();
}

function normalizeOwnerReservation(raw: any): OwnerReservationRecord {
  const medObj =
    raw.medicineId && typeof raw.medicineId === 'object' ? raw.medicineId : null;
  const custObj =
    raw.customerId && typeof raw.customerId === 'object' ? raw.customerId : null;

  const expiresAtDate = raw.expiresAt ? new Date(raw.expiresAt) : new Date();
  const isExpired =
    raw.status === 'expired' ||
    (raw.status === 'active' && expiresAtDate.getTime() <= Date.now());
  const rawStatus: 'active' | 'collected' | 'cancelled' | 'expired' = isExpired
    ? 'expired'
    : raw.status || 'active';

  const isConfirmed = Boolean(raw.confirmedAt);
  let effectiveStatus: OwnerReservationRecord['status'] = rawStatus;
  if (rawStatus === 'active' && isConfirmed) {
    effectiveStatus = 'confirmed';
  }

  const brandOrName = medObj?.brandName || medObj?.name || raw.medicineName || 'Medicine';
  const strength = medObj?.strength || raw.strength;
  const fullMedicineName =
    strength && !String(brandOrName).toLowerCase().includes(String(strength).toLowerCase())
      ? `${brandOrName} ${strength}`
      : brandOrName;

  return {
    id: String(raw._id || raw.id),
    pharmacyId: String(
      raw.pharmacyId && typeof raw.pharmacyId === 'object'
        ? raw.pharmacyId._id || raw.pharmacyId.id
        : raw.pharmacyId
    ),
    medicineId: String(medObj?._id || medObj?.id || raw.medicineId || ''),
    medicineName: fullMedicineName,
    genericName: medObj?.genericName || raw.genericName,
    strength,
    form: medObj?.dosageForm || medObj?.form || raw.form,
    customerId: String(custObj?._id || custObj?.id || raw.customerId || ''),
    customerName:
      (typeof raw.customerName === 'string' && raw.customerName.trim()) ||
      (typeof custObj?.name === 'string' && custObj.name.trim()) ||
      'Customer',
    customerPhone:
      (typeof raw.customerPhone === 'string' && raw.customerPhone.trim()) ||
      (typeof custObj?.phone === 'string' && custObj.phone.trim()) ||
      undefined,
    quantity: typeof raw.quantity === 'number' && raw.quantity >= 1 ? raw.quantity : 1,
    pickupCode: String(raw.pickupCode || '----'),
    status: effectiveStatus,
    rawStatus,
    isConfirmed,
    confirmedAt: raw.confirmedAt ? new Date(raw.confirmedAt).toISOString() : undefined,
    collectedAt: raw.collectedAt ? new Date(raw.collectedAt).toISOString() : undefined,
    expiresAt: expiresAtDate.toISOString(),
    createdAt: raw.createdAt ? new Date(raw.createdAt).toISOString() : new Date().toISOString(),
    updatedAt: raw.updatedAt ? new Date(raw.updatedAt).toISOString() : undefined,
    notes: typeof raw.notes === 'string' && raw.notes.trim() ? raw.notes.trim() : undefined,
    cancellationReason:
      typeof raw.cancellationReason === 'string' && raw.cancellationReason.trim()
        ? raw.cancellationReason.trim()
        : undefined,
  };
}

async function deductStockOnCollection(params: {
  pharmacyId: string;
  medicineId: string;
  quantity: number;
  actorId?: string;
  actorName?: string;
}): Promise<void> {
  if (!isConnected()) return;
  try {
    const pharmOid = Types.ObjectId.isValid(params.pharmacyId)
      ? new Types.ObjectId(params.pharmacyId)
      : params.pharmacyId;
    const medOid = Types.ObjectId.isValid(params.medicineId)
      ? new Types.ObjectId(params.medicineId)
      : params.medicineId;

    const stock = await Stock.findOne({
      $or: [
        { pharmacyId: pharmOid, medicineId: medOid },
        { pharmacyId: params.pharmacyId, medicineId: params.medicineId },
      ],
    });
    if (!stock || typeof stock.save !== 'function') return;
    if (typeof stock.quantity !== 'number') return;

    const oldStatus = stock.status || stock.stockStatus || 'available';
    const currentQuantity = stock.quantity;
    // Quantity was already atomically held/decremented at reservation creation
    const nextStatus = currentQuantity <= 0 ? 'out' : oldStatus;

    stock.status = nextStatus;
    stock.stockStatus = nextStatus;
    stock.updatedAt = new Date();
    if (params.actorId) stock.updatedBy = params.actorId;
    if (params.actorName) stock.updatedByName = params.actorName;
    await stock.save();

    const historyId = generateHistoryId();
    const histDoc = new StockHistory({
      historyId,
      stockId: stock._id,
      pharmacyId: pharmOid,
      medicineId: medOid,
      oldStatus,
      newStatus: nextStatus,
      oldQuantity: currentQuantity,
      newQuantity: currentQuantity,
      changedBy: params.actorId || null,
      changedByName: params.actorName || 'Counter Pickup',
      changedAt: new Date(),
    });
    await histDoc.save().catch(() => undefined);
  } catch {
    // Non-blocking stock deduction sync
  }
}

const inMemoryReservations = new Map<string, any>();

async function resolveReservationHoldHours(): Promise<number> {
  try {
    const q = await getQualityThresholds();
    if (typeof q.reservationHoldHours === 'number' && Number.isFinite(q.reservationHoldHours) && q.reservationHoldHours > 0) {
      return q.reservationHoldHours;
    }
  } catch {
    // fallback to default 2 hours
  }
  return 2;
}

async function restoreStockForReservations(
  items: Array<{ pharmacyId: unknown; medicineId: unknown; quantity?: number }>
): Promise<void> {
  if (!isDatabaseConnected() || items.length === 0) return;
  for (const item of items) {
    const qty = typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1;
    const pharmId = String(item.pharmacyId);
    const medId = String(item.medicineId);
    const pharmFilter = Types.ObjectId.isValid(pharmId) ? { $in: [pharmId, new Types.ObjectId(pharmId)] } : pharmId;
    const medFilter = Types.ObjectId.isValid(medId) ? { $in: [medId, new Types.ObjectId(medId)] } : medId;
    try {
      const stock = await Stock.findOne({ pharmacyId: pharmFilter, medicineId: medFilter });
      if (stock && typeof stock.quantity === 'number') {
        stock.quantity += qty;
        if (stock.quantity > 0 && (stock.status === 'out' || stock.stockStatus === 'out')) {
          stock.status = stock.quantity <= 3 ? 'low' : 'available';
          stock.stockStatus = stock.status;
        }
        await stock.save();
      }
    } catch {
      // non-blocking stock restoration
    }
  }
}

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

export function getAllInMemoryReservations(): any[] {
  return Array.from(inMemoryReservations.values());
}

function restoreInMemoryStockForReservation(pharmacyId: string, medicineId: string, quantity = 1): any | null {
  const stock = getAllInMemoryStocks().find(
    (s: any) => String(s.pharmacyId) === pharmacyId && String(s.medicineId) === medicineId
  );
  if (stock && typeof stock.quantity === 'number') {
    stock.quantity += quantity;
    if (stock.quantity > 0 && (stock.status === 'out' || stock.stockStatus === 'out')) {
      stock.status = stock.quantity <= 3 ? 'low' : 'available';
      stock.stockStatus = stock.status;
    }
    stock.updatedAt = new Date();
  }
  return stock || null;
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
      const holdHours = await resolveReservationHoldHours();
      const expiresAt = new Date(Date.now() + holdHours * 60 * 60 * 1000);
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
      const ownerId = pharmacy.ownerId ? String(pharmacy.ownerId) : null;
      const pharmIdStr = String(pharmacy._id || pharmacy.id);
      const medIdStr = String(medicine.id);
      publishRealtimeEvent({
        event: 'reservation.created',
        resourceId: resId,
        resourceType: 'reservation',
        data: {
          reservationId: resId,
          pharmacyId: pharmIdStr,
          pharmacyName: pharmacy.name,
          medicineId: medIdStr,
          medicineName: medicine.name,
          quantity: requestedQty,
          status: 'active',
          expiresAt: expiresAt.toISOString(),
        },
        target: {
          roles: ['ADMIN'],
          userIds: [String(data.customerId), ...(ownerId ? [ownerId] : [])],
          pharmacyIds: [pharmIdStr],
        },
      });
      publishRealtimeEvent({
        event: 'inventory.updated',
        resourceId: `${pharmIdStr}:${medIdStr}`,
        resourceType: 'inventory',
        data: {
          pharmacyId: pharmIdStr,
          medicineId: medIdStr,
          status: stock.status,
          quantity: stock.quantity,
          updatedAt: now.toISOString(),
        },
        target: {
          roles: ['ADMIN'],
          userIds: ownerId ? [ownerId] : [],
          pharmacyIds: [pharmIdStr],
          publicVerifiedCustomerSignal: true,
        },
      });
      return record;
    }

    if (!mongoose.Types.ObjectId.isValid(data.pharmacyId) || !mongoose.Types.ObjectId.isValid(data.medicineId)) {
      const err = new Error('Invalid ID format.');
      (err as any).status = 400;
      throw err;
    }

    const pharmacy = await Pharmacy.findOne({
      _id: data.pharmacyId,
      status: { $ne: 'suspended' },
      $or: [{ verificationStatus: 'Verified' }, { status: 'verified' }],
    });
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

    let savedStockStatus: string | undefined;
    let savedStockQty: number | undefined;
    if (isDatabaseConnected()) {
      const pharmFilter = Types.ObjectId.isValid(data.pharmacyId)
        ? { $in: [data.pharmacyId, new Types.ObjectId(data.pharmacyId)] }
        : data.pharmacyId;
      const medFilter = Types.ObjectId.isValid(data.medicineId)
        ? { $in: [data.medicineId, new Types.ObjectId(data.medicineId)] }
        : data.medicineId;

      // Atomic conditional stock decrement to prevent overselling under concurrency
      const updatedStock = await Stock.findOneAndUpdate(
        {
          pharmacyId: pharmFilter,
          medicineId: medFilter,
          status: { $nin: ['out', 'unverified'] },
          stockStatus: { $nin: ['out', 'unverified'] },
          $or: [{ quantity: { $gte: requestedQty } }, { quantity: { $exists: false } }, { quantity: null }],
        },
        { $inc: { quantity: -requestedQty } },
        { new: true }
      );
      if (!updatedStock) {
        const err = new Error('Insufficient stock reported by pharmacy to complete reservation hold.');
        (err as any).status = 409;
        throw err;
      }
      savedStockQty = typeof updatedStock.quantity === 'number' ? Math.max(0, updatedStock.quantity) : undefined;
      savedStockStatus = updatedStock.status || updatedStock.stockStatus;
      if (typeof updatedStock.quantity === 'number' && updatedStock.quantity <= 0) {
        savedStockStatus = 'out';
        await Stock.updateOne(
          { _id: updatedStock._id },
          { $set: { status: 'out', stockStatus: 'out', quantity: 0 } }
        ).catch(() => undefined);
      }
    } else {
      const stock = await Stock.findOne({ pharmacyId: data.pharmacyId, medicineId: data.medicineId });
      if (!stock || (stock.stockStatus || stock.status) === 'out' || (stock.quantity !== undefined && stock.quantity < requestedQty)) {
        const err = new Error('Insufficient stock reported by pharmacy to complete reservation hold.');
        (err as any).status = 409;
        throw err;
      }
      savedStockStatus = stock.status || stock.stockStatus;
      savedStockQty = stock.quantity;
    }

    const pickupCode = Math.floor(1000 + Math.random() * 9000).toString();
    const holdHours = await resolveReservationHoldHours();
    const expiresAt = new Date(Date.now() + holdHours * 60 * 60 * 1000);

    const reservation = new Reservation({
      customerId: data.customerId,
      pharmacyId: data.pharmacyId,
      medicineId: data.medicineId,
      pickupCode,
      quantity: requestedQty,
      status: 'active',
      expiresAt,
      customerName: data.customerName?.trim() || undefined,
      customerPhone: data.customerPhone?.trim() || undefined,
      notes: data.notes?.trim() || undefined,
    });

    await reservation.save();

    const pharmIdStr = String(pharmacy._id || pharmacy.id || data.pharmacyId);
    const ownerId = (pharmacy as any).ownerId ? String((pharmacy as any).ownerId) : null;
    const medIdStr = String(medicine._id || medicine.id || data.medicineId);
    const resIdStr = String(reservation._id || reservation.id);
    const medDisplayName = (medicine as any).brandName || (medicine as any).name || 'Medicine';

    publishRealtimeEvent({
      event: 'reservation.created',
      resourceId: resIdStr,
      resourceType: 'reservation',
      data: {
        reservationId: resIdStr,
        pharmacyId: pharmIdStr,
        pharmacyName: pharmacy.name,
        medicineId: medIdStr,
        medicineName: medDisplayName,
        quantity: requestedQty,
        status: 'active',
        expiresAt: expiresAt.toISOString(),
      },
      target: {
        roles: ['ADMIN'],
        userIds: [String(data.customerId), ...(ownerId ? [ownerId] : [])],
        pharmacyIds: [pharmIdStr],
      },
    });
    publishRealtimeEvent({
      event: 'inventory.updated',
      resourceId: `${pharmIdStr}:${medIdStr}`,
      resourceType: 'inventory',
      data: {
        pharmacyId: pharmIdStr,
        medicineId: medIdStr,
        status: savedStockStatus,
        quantity: savedStockQty,
        updatedAt: new Date().toISOString(),
      },
      target: {
        roles: ['ADMIN'],
        userIds: ownerId ? [ownerId] : [],
        pharmacyIds: [pharmIdStr],
        publicVerifiedCustomerSignal: true,
      },
    });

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

    if (isConnected()) {
      const now = new Date();
      const expiredDocs = await Reservation.find({
        customerId,
        status: 'active',
        expiresAt: { $lte: now },
      })
        .select('pharmacyId medicineId quantity')
        .lean()
        .catch(() => []);
      if (expiredDocs.length > 0) {
        await Reservation.updateMany(
          { customerId, status: 'active', expiresAt: { $lte: now } },
          { $set: { status: 'expired' } }
        ).catch(() => undefined);
        await restoreStockForReservations(expiredDocs);
      }
    }
    return execQuery<IReservation[]>(
      Reservation.find({ customerId })
        .populate('pharmacyId', 'name address phone')
        .populate('medicineId', 'brandName name genericName strength dosageForm form')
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
      const ownerId = await resolvePharmacyOwnerId(pharmacyId);
      publishRealtimeEvent({
        event: 'reservation.updated',
        resourceId: String(reservation.id || reservation._id),
        resourceType: 'reservation',
        data: {
          reservationId: String(reservation.id || reservation._id),
          pharmacyId,
          medicineId,
          status: 'cancelled',
          reason: reservation.cancellationReason,
        },
        target: {
          roles: ['ADMIN'],
          userIds: [String(customerId), ...(ownerId ? [ownerId] : [])],
          pharmacyIds: [pharmacyId],
        },
      });
      publishRealtimeEvent({
        event: 'inventory.updated',
        resourceId: `${pharmacyId}:${medicineId}`,
        resourceType: 'inventory',
        data: {
          pharmacyId,
          medicineId,
          status: stock?.status,
          quantity: stock?.quantity,
          updatedAt: new Date().toISOString(),
        },
        target: {
          roles: ['ADMIN'],
          userIds: ownerId ? [ownerId] : [],
          pharmacyIds: [pharmacyId],
          publicVerifiedCustomerSignal: true,
        },
      });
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
      await restoreStockForReservations([
        {
          pharmacyId: reservation.pharmacyId,
          medicineId: reservation.medicineId,
          quantity: reservation.quantity || 1,
        },
      ]);
    }

    const pharmIdStr = String(reservation.pharmacyId);
    const medIdStr = String(reservation.medicineId);
    const ownerId = await resolvePharmacyOwnerId(pharmIdStr);
    publishRealtimeEvent({
      event: 'reservation.updated',
      resourceId: String(reservation._id),
      resourceType: 'reservation',
      data: {
        reservationId: String(reservation._id),
        pharmacyId: pharmIdStr,
        medicineId: medIdStr,
        status: 'cancelled',
        reason: reservation.cancellationReason,
      },
      target: {
        roles: ['ADMIN'],
        userIds: [String(customerId), ...(ownerId ? [ownerId] : [])],
        pharmacyIds: [pharmIdStr],
      },
    });
    publishRealtimeEvent({
      event: 'inventory.updated',
      resourceId: `${pharmIdStr}:${medIdStr}`,
      resourceType: 'inventory',
      data: {
        pharmacyId: pharmIdStr,
        medicineId: medIdStr,
        updatedAt: new Date().toISOString(),
      },
      target: {
        roles: ['ADMIN'],
        userIds: ownerId ? [ownerId] : [],
        pharmacyIds: [pharmIdStr],
        publicVerifiedCustomerSignal: true,
      },
    });

    return reservation;
  }

  async collectReservation(customerId: string, reservationId: string): Promise<IReservation | any> {
    assertDatabaseAvailable();
    if (useInMemoryFallback()) {
      const reservation = inMemoryReservations.get(reservationId);
      if (!reservation || String(reservation.customerId) !== String(customerId)) {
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
      reservation.collectedAt = new Date();
      reservation.collectedBy = customerId;
      reservation.updatedAt = new Date();

      const pharmIdStr = String(reservation.pharmacyId?._id || reservation.pharmacyId);
      const medIdStr = String(reservation.medicineId?._id || reservation.medicineId);
      const ownerId = await resolvePharmacyOwnerId(pharmIdStr);
      publishRealtimeEvent({
        event: 'reservation.updated',
        resourceId: String(reservation._id || reservation.id),
        resourceType: 'reservation',
        data: {
          reservationId: String(reservation._id || reservation.id),
          pharmacyId: pharmIdStr,
          pharmacyName: reservation.pharmacyName,
          medicineId: medIdStr,
          medicineName: reservation.medicineName,
          status: 'collected',
          collectedAt: reservation.collectedAt.toISOString(),
        },
        target: {
          roles: ['ADMIN'],
          userIds: [String(customerId), ...(ownerId ? [ownerId] : [])],
          pharmacyIds: [pharmIdStr],
        },
      });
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
      const err = new Error('Only active reservations can be marked as collected.');
      (err as any).status = 400;
      throw err;
    }

    reservation.status = 'collected';
    reservation.collectedAt = new Date();
    reservation.collectedBy = customerId;
    await reservation.save();

    await deductStockOnCollection({
      pharmacyId: String(reservation.pharmacyId),
      medicineId: String(reservation.medicineId),
      quantity: reservation.quantity,
      actorId: customerId,
      actorName: reservation.customerName || 'Customer Pickup',
    });

    const pharmIdStr = String(reservation.pharmacyId);
    const medIdStr = String(reservation.medicineId);
    const ownerId = await resolvePharmacyOwnerId(pharmIdStr);
    publishRealtimeEvent({
      event: 'reservation.updated',
      resourceId: String(reservation._id),
      resourceType: 'reservation',
      data: {
        reservationId: String(reservation._id),
        pharmacyId: pharmIdStr,
        medicineId: medIdStr,
        status: 'collected',
        collectedAt: reservation.collectedAt?.toISOString(),
      },
      target: {
        roles: ['ADMIN'],
        userIds: [String(customerId), ...(ownerId ? [ownerId] : [])],
        pharmacyIds: [pharmIdStr],
      },
    });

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
          const pharmacyId = String(r.pharmacyId?._id || r.pharmacyId);
          const medicineId = String(r.medicineId?._id || r.medicineId);
          const stock = getAllInMemoryStocks().find(
            (s: any) => String(s.pharmacyId) === pharmacyId && String(s.medicineId) === medicineId
          );
          if (stock && typeof stock.quantity === 'number') {
            stock.quantity += r.quantity || 1;
            if (stock.quantity > 0 && stock.status === 'out') {
              stock.status = stock.quantity <= 3 ? 'low' : 'available';
            }
          }
          count += 1;
        }
      }
      if (count > 0) {
        for (const r of inMemoryReservations.values()) {
          if (r.status === 'expired' && r.updatedAt === referenceDate) {
            const pharmIdStr = String(r.pharmacyId?._id || r.pharmacyId);
            const medIdStr = String(r.medicineId?._id || r.medicineId);
            const ownerId = await resolvePharmacyOwnerId(pharmIdStr);
            publishRealtimeEvent({
              event: 'reservation.updated',
              resourceId: String(r._id || r.id),
              resourceType: 'reservation',
              data: {
                reservationId: String(r._id || r.id),
                pharmacyId: pharmIdStr,
                medicineId: medIdStr,
                status: 'expired',
              },
              target: {
                roles: ['ADMIN'],
                userIds: [String(r.customerId), ...(ownerId ? [ownerId] : [])],
                pharmacyIds: [pharmIdStr],
              },
            });
          }
        }
      }
      return count;
    }

    const expiredDocs = isDatabaseConnected()
      ? await Reservation.find({
          status: 'active',
          expiresAt: { [String.fromCharCode(36) + 'lte']: referenceDate },
        })
          .select('_id customerId pharmacyId medicineId quantity')
          .lean()
          .catch(() => [])
      : [];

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

    if (expiredDocs.length > 0) {
      await restoreStockForReservations(expiredDocs);
      if ((result.modifiedCount || 0) > 0) {
        for (const doc of expiredDocs as any[]) {
          const pharmIdStr = String(doc.pharmacyId);
          const medIdStr = String(doc.medicineId);
          const ownerId = await resolvePharmacyOwnerId(pharmIdStr);
          publishRealtimeEvent({
            event: 'reservation.updated',
            resourceId: String(doc._id),
            resourceType: 'reservation',
            data: {
              reservationId: String(doc._id),
              pharmacyId: pharmIdStr,
              medicineId: medIdStr,
              status: 'expired',
            },
            target: {
              roles: ['ADMIN'],
              userIds: [String(doc.customerId), ...(ownerId ? [ownerId] : [])],
              pharmacyIds: [pharmIdStr],
            },
          });
        }
      }
    }
    return result.modifiedCount || 0;
  }

  // ========================================================================
  // Pharmacy Owner Counter Operations
  // ========================================================================

  async getPharmacyReservations(
    ownerId: string,
    filters?: { status?: string; q?: string }
  ): Promise<OwnerReservationsResponse> {
    assertDatabaseAvailable();
    const pharmacy = await findPharmacyByOwner(ownerId);
    if (!pharmacy) {
      throw new ApplicationError(
        'No authorized pharmacy record found for this account.',
        'NOT_FOUND',
        404
      );
    }
    assertPharmacyOwnership(pharmacy, ownerId);

    const pharmacyId = String((pharmacy as any)._id || (pharmacy as any).id);
    if (!isConnected()) {
      if (!useInMemoryFallback()) {
        return {
          reservations: [],
          summary: {
            total: 0,
            active: 0,
            pendingConfirmation: 0,
            confirmed: 0,
            collected: 0,
            cancelled: 0,
            expired: 0,
          },
        };
      }

      await this.sweepExpiredReservations();
      const rawMemList = Array.from(inMemoryReservations.values())
        .filter((r) => String(r.pharmacyId?._id || r.pharmacyId) === pharmacyId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const normalizedAll = rawMemList.map(normalizeOwnerReservation);
      const summary = {
        total: normalizedAll.length,
        active: 0,
        pendingConfirmation: 0,
        confirmed: 0,
        collected: 0,
        cancelled: 0,
        expired: 0,
      };
      for (const item of normalizedAll) {
        if (item.status === 'active') {
          summary.active += 1;
          summary.pendingConfirmation += 1;
        } else if (item.status === 'confirmed') {
          summary.active += 1;
          summary.confirmed += 1;
        } else if (item.status === 'collected') {
          summary.collected += 1;
        } else if (item.status === 'cancelled') {
          summary.cancelled += 1;
        } else if (item.status === 'expired') {
          summary.expired += 1;
        }
      }
      let filtered = normalizedAll;
      const statusFilter = (filters?.status || '').trim().toLowerCase();
      if (statusFilter && statusFilter !== 'all') {
        if (statusFilter === 'active') {
          filtered = filtered.filter((r) => r.status === 'active' || r.status === 'confirmed');
        } else if (statusFilter === 'pending') {
          filtered = filtered.filter((r) => r.status === 'active');
        } else {
          filtered = filtered.filter((r) => r.status === statusFilter);
        }
      }
      const qClean = (filters?.q || '').trim().toLowerCase();
      if (qClean) {
        filtered = filtered.filter((r) =>
          `${r.pickupCode} ${r.medicineName} ${r.genericName || ''} ${r.customerName} ${r.customerPhone || ''}`
            .toLowerCase()
            .includes(qClean)
        );
      }
      return { reservations: filtered, summary };
    }

    const pharmOid = Types.ObjectId.isValid(pharmacyId)
      ? new Types.ObjectId(pharmacyId)
      : pharmacyId;

    const now = new Date();
    const expiredOwnerDocs = await Reservation.find({
      pharmacyId: pharmOid,
      status: 'active',
      expiresAt: { $lte: now },
    })
      .select('pharmacyId medicineId quantity')
      .lean()
      .catch(() => []);
    if (expiredOwnerDocs.length > 0) {
      await Reservation.updateMany(
        { pharmacyId: pharmOid, status: 'active', expiresAt: { $lte: now } },
        { $set: { status: 'expired' } }
      ).catch(() => undefined);
      await restoreStockForReservations(expiredOwnerDocs);
    }

    const rawList = await execQuery<any[]>(
      Reservation.find({ pharmacyId: pharmOid })
        .populate('customerId', 'name email phone')
        .populate('medicineId', 'brandName name genericName strength dosageForm form')
        .sort({ createdAt: -1 }),
      { lean: true }
    );

    const normalizedAll = rawList.map(normalizeOwnerReservation);

    const summary = {
      total: normalizedAll.length,
      active: 0,
      pendingConfirmation: 0,
      confirmed: 0,
      collected: 0,
      cancelled: 0,
      expired: 0,
    };
    for (const item of normalizedAll) {
      if (item.status === 'active') {
        summary.active += 1;
        summary.pendingConfirmation += 1;
      } else if (item.status === 'confirmed') {
        summary.active += 1;
        summary.confirmed += 1;
      } else if (item.status === 'collected') {
        summary.collected += 1;
      } else if (item.status === 'cancelled') {
        summary.cancelled += 1;
      } else if (item.status === 'expired') {
        summary.expired += 1;
      }
    }

    let filtered = normalizedAll;
    const statusFilter = (filters?.status || '').trim().toLowerCase();
    if (statusFilter && statusFilter !== 'all') {
      if (statusFilter === 'active') {
        filtered = filtered.filter((r) => r.status === 'active' || r.status === 'confirmed');
      } else if (statusFilter === 'pending') {
        filtered = filtered.filter((r) => r.status === 'active');
      } else {
        filtered = filtered.filter((r) => r.status === statusFilter);
      }
    }

    const qClean = (filters?.q || '').trim().toLowerCase();
    if (qClean) {
      filtered = filtered.filter((r) =>
        `${r.pickupCode} ${r.medicineName} ${r.genericName || ''} ${r.customerName} ${r.customerPhone || ''}`
          .toLowerCase()
          .includes(qClean)
      );
    }

    return { reservations: filtered, summary };
  }

  async confirmOwnerReservation(
    ownerId: string,
    reservationId: string
  ): Promise<OwnerReservationRecord> {
    assertDatabaseAvailable();
    const pharmacy = await findPharmacyByOwner(ownerId);
    if (!pharmacy) {
      throw new ApplicationError('No authorized pharmacy record found.', 'NOT_FOUND', 404);
    }
    assertPharmacyOwnership(pharmacy, ownerId);
    assertPharmacyVerifiedForInventoryWrite(pharmacy.status);

    const pharmacyId = String((pharmacy as any)._id || (pharmacy as any).id);
    if (useInMemoryFallback()) {
      const memResv = inMemoryReservations.get(reservationId);
      if (!memResv || String(memResv.pharmacyId?._id || memResv.pharmacyId) !== pharmacyId) {
        throw new ApplicationError('Reservation not found for this pharmacy.', 'NOT_FOUND', 404);
      }
      if (memResv.status === 'active' && new Date(memResv.expiresAt).getTime() <= Date.now()) {
        memResv.status = 'expired';
        memResv.updatedAt = new Date();
        throw new ApplicationError('This reservation hold has expired.', 'CONFLICT', 409);
      }
      if (memResv.status !== 'active') {
        throw new ApplicationError(
          `Cannot confirm a reservation in "${memResv.status}" state.`,
          'CONFLICT',
          409
        );
      }
      memResv.confirmedAt = new Date();
      memResv.confirmedBy = ownerId;
      memResv.updatedAt = new Date();
      const normalized = normalizeOwnerReservation(memResv);
      publishRealtimeEvent({
        event: 'reservation.updated',
        resourceId: normalized.id,
        resourceType: 'reservation',
        data: {
          reservationId: normalized.id,
          pharmacyId: normalized.pharmacyId,
          pharmacyName: pharmacy.name,
          medicineId: normalized.medicineId,
          medicineName: normalized.medicineName,
          status: normalized.status,
          rawStatus: normalized.rawStatus,
          isConfirmed: normalized.isConfirmed,
          confirmedAt: normalized.confirmedAt,
        },
        target: {
          roles: ['ADMIN'],
          userIds: [normalized.customerId, ownerId],
          pharmacyIds: [normalized.pharmacyId],
        },
      });
      return normalized;
    }

    if (!Types.ObjectId.isValid(reservationId)) {
      throw new ApplicationError('Invalid reservation ID format.', 'VALIDATION_ERROR', 400);
    }

    const reservation = await Reservation.findOne({ _id: reservationId, pharmacyId });
    if (!reservation) {
      throw new ApplicationError('Reservation not found for this pharmacy.', 'NOT_FOUND', 404);
    }

    if (reservation.status === 'active' && reservation.expiresAt.getTime() <= Date.now()) {
      reservation.status = 'expired';
      await reservation.save();
      throw new ApplicationError('This reservation hold has expired.', 'CONFLICT', 409);
    }

    if (reservation.status !== 'active') {
      throw new ApplicationError(
        `Cannot confirm a reservation in "${reservation.status}" state.`,
        'CONFLICT',
        409
      );
    }

    reservation.confirmedAt = new Date();
    reservation.confirmedBy = ownerId;
    await reservation.save();

    const populated = await Reservation.findById(reservation._id)
      .populate('customerId', 'name email phone')
      .populate('medicineId', 'brandName name genericName strength dosageForm form')
      .lean();
    const normalized = normalizeOwnerReservation(populated || reservation);
    publishRealtimeEvent({
      event: 'reservation.updated',
      resourceId: normalized.id,
      resourceType: 'reservation',
      data: {
        reservationId: normalized.id,
        pharmacyId: normalized.pharmacyId,
        pharmacyName: pharmacy.name,
        medicineId: normalized.medicineId,
        medicineName: normalized.medicineName,
        status: normalized.status,
        rawStatus: normalized.rawStatus,
        isConfirmed: normalized.isConfirmed,
        confirmedAt: normalized.confirmedAt,
      },
      target: {
        roles: ['ADMIN'],
        userIds: [normalized.customerId, ownerId],
        pharmacyIds: [normalized.pharmacyId],
      },
    });
    return normalized;
  }

  async collectOwnerReservation(
    ownerId: string,
    reservationId: string,
    pickupCode?: string,
    actorName?: string
  ): Promise<OwnerReservationRecord> {
    assertDatabaseAvailable();
    const pharmacy = await findPharmacyByOwner(ownerId);
    if (!pharmacy) {
      throw new ApplicationError('No authorized pharmacy record found.', 'NOT_FOUND', 404);
    }
    assertPharmacyOwnership(pharmacy, ownerId);
    assertPharmacyVerifiedForInventoryWrite(pharmacy.status);

    const pharmacyId = String((pharmacy as any)._id || (pharmacy as any).id);
    if (useInMemoryFallback()) {
      const memResv = inMemoryReservations.get(reservationId);
      if (!memResv || String(memResv.pharmacyId?._id || memResv.pharmacyId) !== pharmacyId) {
        throw new ApplicationError('Reservation not found for this pharmacy.', 'NOT_FOUND', 404);
      }
      if (memResv.status === 'active' && new Date(memResv.expiresAt).getTime() <= Date.now()) {
        memResv.status = 'expired';
        memResv.updatedAt = new Date();
        throw new ApplicationError('This reservation hold has expired.', 'CONFLICT', 409);
      }
      if (memResv.status !== 'active') {
        throw new ApplicationError(
          `Cannot mark collected from "${memResv.status}" state.`,
          'CONFLICT',
          409
        );
      }
      if (pickupCode !== undefined && pickupCode.trim() !== '') {
        if (String(memResv.pickupCode).trim() !== pickupCode.trim()) {
          throw new ApplicationError(
            'Pickup verification code does not match. Ask the customer to confirm their 4-digit code.',
            'INVALID_PICKUP_CODE',
            422,
            { pickupCode: 'Pickup code does not match this hold.' }
          );
        }
      }
      memResv.status = 'collected';
      memResv.collectedAt = new Date();
      memResv.collectedBy = ownerId;
      memResv.updatedAt = new Date();
      const normalized = normalizeOwnerReservation(memResv);
      publishRealtimeEvent({
        event: 'reservation.updated',
        resourceId: normalized.id,
        resourceType: 'reservation',
        data: {
          reservationId: normalized.id,
          pharmacyId: normalized.pharmacyId,
          pharmacyName: pharmacy.name,
          medicineId: normalized.medicineId,
          medicineName: normalized.medicineName,
          status: normalized.status,
          rawStatus: normalized.rawStatus,
          collectedAt: normalized.collectedAt,
        },
        target: {
          roles: ['ADMIN'],
          userIds: [normalized.customerId, ownerId],
          pharmacyIds: [normalized.pharmacyId],
        },
      });
      return normalized;
    }

    if (!Types.ObjectId.isValid(reservationId)) {
      throw new ApplicationError('Invalid reservation ID format.', 'VALIDATION_ERROR', 400);
    }

    const reservation = await Reservation.findOne({ _id: reservationId, pharmacyId });
    if (!reservation) {
      throw new ApplicationError('Reservation not found for this pharmacy.', 'NOT_FOUND', 404);
    }

    if (reservation.status === 'active' && reservation.expiresAt.getTime() <= Date.now()) {
      reservation.status = 'expired';
      await reservation.save();
      throw new ApplicationError('This reservation hold has expired.', 'CONFLICT', 409);
    }

    if (reservation.status !== 'active') {
      throw new ApplicationError(
        `Cannot mark collected from "${reservation.status}" state.`,
        'CONFLICT',
        409
      );
    }

    if (pickupCode !== undefined && pickupCode.trim() !== '') {
      if (String(reservation.pickupCode).trim() !== pickupCode.trim()) {
        throw new ApplicationError(
          'Pickup verification code does not match. Ask the customer to confirm their 4-digit code.',
          'INVALID_PICKUP_CODE',
          422,
          { pickupCode: 'Pickup code does not match this hold.' }
        );
      }
    }

    reservation.status = 'collected';
    reservation.collectedAt = new Date();
    reservation.collectedBy = ownerId;
    await reservation.save();

    await deductStockOnCollection({
      pharmacyId,
      medicineId: String(reservation.medicineId),
      quantity: reservation.quantity,
      actorId: ownerId,
      actorName: actorName || pharmacy.ownerName || pharmacy.name || 'Pharmacy Counter',
    });

    const populated = await Reservation.findById(reservation._id)
      .populate('customerId', 'name email phone')
      .populate('medicineId', 'brandName name genericName strength dosageForm form')
      .lean();
    const normalized = normalizeOwnerReservation(populated || reservation);
    publishRealtimeEvent({
      event: 'reservation.updated',
      resourceId: normalized.id,
      resourceType: 'reservation',
      data: {
        reservationId: normalized.id,
        pharmacyId: normalized.pharmacyId,
        pharmacyName: pharmacy.name,
        medicineId: normalized.medicineId,
        medicineName: normalized.medicineName,
        status: normalized.status,
        rawStatus: normalized.rawStatus,
        collectedAt: normalized.collectedAt,
      },
      target: {
        roles: ['ADMIN'],
        userIds: [normalized.customerId, ownerId],
        pharmacyIds: [normalized.pharmacyId],
      },
    });
    return normalized;
  }

  async releaseOwnerReservation(
    ownerId: string,
    reservationId: string,
    reason?: string
  ): Promise<OwnerReservationRecord> {
    assertDatabaseAvailable();
    const pharmacy = await findPharmacyByOwner(ownerId);
    if (!pharmacy) {
      throw new ApplicationError('No authorized pharmacy record found.', 'NOT_FOUND', 404);
    }
    assertPharmacyOwnership(pharmacy, ownerId);
    assertPharmacyVerifiedForInventoryWrite(pharmacy.status);

    const cleanReason = typeof reason === 'string' ? reason.trim() : '';
    if (!cleanReason) {
      throw new ApplicationError(
        'Please provide a reason before releasing this reservation hold.',
        'VALIDATION_ERROR',
        422,
        { reason: 'A release reason is required.' }
      );
    }

    const pharmacyId = String((pharmacy as any)._id || (pharmacy as any).id);
    if (useInMemoryFallback()) {
      const memResv = inMemoryReservations.get(reservationId);
      if (!memResv || String(memResv.pharmacyId?._id || memResv.pharmacyId) !== pharmacyId) {
        throw new ApplicationError('Reservation not found for this pharmacy.', 'NOT_FOUND', 404);
      }
      if (memResv.status !== 'active') {
        throw new ApplicationError(
          `Cannot release a reservation in "${memResv.status}" state.`,
          'CONFLICT',
          409
        );
      }
      memResv.status = 'cancelled';
      memResv.cancellationReason = cleanReason;
      memResv.updatedAt = new Date();
      const restoredStock = restoreInMemoryStockForReservation(
        pharmacyId,
        String(memResv.medicineId?._id || memResv.medicineId),
        memResv.quantity || 1
      );
      const normalized = normalizeOwnerReservation(memResv);
      publishRealtimeEvent({
        event: 'reservation.updated',
        resourceId: normalized.id,
        resourceType: 'reservation',
        data: {
          reservationId: normalized.id,
          pharmacyId: normalized.pharmacyId,
          pharmacyName: pharmacy.name,
          medicineId: normalized.medicineId,
          medicineName: normalized.medicineName,
          status: normalized.status,
          rawStatus: normalized.rawStatus,
          reason: normalized.cancellationReason,
        },
        target: {
          roles: ['ADMIN'],
          userIds: [normalized.customerId, ownerId],
          pharmacyIds: [normalized.pharmacyId],
        },
      });
      publishRealtimeEvent({
        event: 'inventory.updated',
        resourceId: `${normalized.pharmacyId}:${normalized.medicineId}`,
        resourceType: 'inventory',
        data: {
          pharmacyId: normalized.pharmacyId,
          medicineId: normalized.medicineId,
          status: restoredStock?.status,
          quantity: restoredStock?.quantity,
          updatedAt: new Date().toISOString(),
        },
        target: {
          roles: ['ADMIN'],
          userIds: [ownerId],
          pharmacyIds: [normalized.pharmacyId],
          publicVerifiedCustomerSignal: true,
        },
      });
      return normalized;
    }

    if (!Types.ObjectId.isValid(reservationId)) {
      throw new ApplicationError('Invalid reservation ID format.', 'VALIDATION_ERROR', 400);
    }

    const reservation = await Reservation.findOne({ _id: reservationId, pharmacyId });
    if (!reservation) {
      throw new ApplicationError('Reservation not found for this pharmacy.', 'NOT_FOUND', 404);
    }

    if (reservation.status !== 'active') {
      throw new ApplicationError(
        `Cannot release a reservation in "${reservation.status}" state.`,
        'CONFLICT',
        409
      );
    }

    reservation.status = 'cancelled';
    reservation.cancellationReason = cleanReason;
    await reservation.save();

    if (isDatabaseConnected()) {
      await restoreStockForReservations([
        {
          pharmacyId: reservation.pharmacyId,
          medicineId: reservation.medicineId,
          quantity: reservation.quantity || 1,
        },
      ]);
    }

    const populated = await Reservation.findById(reservation._id)
      .populate('customerId', 'name email phone')
      .populate('medicineId', 'brandName name genericName strength dosageForm form')
      .lean();
    const normalized = normalizeOwnerReservation(populated || reservation);
    publishRealtimeEvent({
      event: 'reservation.updated',
      resourceId: normalized.id,
      resourceType: 'reservation',
      data: {
        reservationId: normalized.id,
        pharmacyId: normalized.pharmacyId,
        pharmacyName: pharmacy.name,
        medicineId: normalized.medicineId,
        medicineName: normalized.medicineName,
        status: normalized.status,
        rawStatus: normalized.rawStatus,
        reason: normalized.cancellationReason,
      },
      target: {
        roles: ['ADMIN'],
        userIds: [normalized.customerId, ownerId],
        pharmacyIds: [normalized.pharmacyId],
      },
    });
    publishRealtimeEvent({
      event: 'inventory.updated',
      resourceId: `${normalized.pharmacyId}:${normalized.medicineId}`,
      resourceType: 'inventory',
      data: {
        pharmacyId: normalized.pharmacyId,
        medicineId: normalized.medicineId,
        updatedAt: new Date().toISOString(),
      },
      target: {
        roles: ['ADMIN'],
        userIds: [ownerId],
        pharmacyIds: [normalized.pharmacyId],
        publicVerifiedCustomerSignal: true,
      },
    });
    return normalized;
  }
}

export const reservationService = new ReservationService();
