import mongoose from 'mongoose';
import { AlertSubscription, IAlertSubscription } from '../models/AlertSubscription';
import { Medicine } from '../models/Medicine';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';
import { execQuery } from '../utils/queryHelpers';
import { findMedicineById } from './stockService';
import { publishRealtimeEvent } from '../realtime/realtimeService';

export interface CreateSubscriptionDTO {
  customerId: string;
  medicineId: string;
  contactMethod: 'email' | 'phone';
  contactValue: string;
  searchArea: string;
}

const inMemorySubscriptions = new Map<string, any>();

function useInMemoryFallback(): boolean {
  return (
    !isDatabaseConnected() &&
    process.env.NODE_ENV !== 'test' &&
    !process.env.JEST_WORKER_ID
  );
}

export function clearInMemorySubscriptions(): void {
  inMemorySubscriptions.clear();
}

export class AlertSubscriptionService {
  async createSubscription(data: CreateSubscriptionDTO): Promise<IAlertSubscription | any> {
    assertDatabaseAvailable();

    if (useInMemoryFallback()) {
      const medicine = await findMedicineById(String(data.medicineId));
      if (!medicine || !medicine.active) {
        const err = new Error('Medicine not found in active catalogue.');
        (err as any).status = 404;
        throw err;
      }

      for (const sub of inMemorySubscriptions.values()) {
        if (
          String(sub.customerId) === String(data.customerId) &&
          String(sub.medicineId) === String(data.medicineId) &&
          sub.active === true
        ) {
          const err = new Error('You already have an active restock alert for this medicine.');
          (err as any).status = 409;
          throw err;
        }
      }

      const subId = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const now = new Date();
      const sub = {
        _id: subId,
        id: subId,
        customerId: data.customerId,
        medicineId: String(medicine.id),
        medicineName: `${medicine.name} (${medicine.strength})`,
        contactMethod: data.contactMethod,
        contactValue: data.contactValue.trim(),
        searchArea: data.searchArea.trim(),
        active: true,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      inMemorySubscriptions.set(subId, sub);
      return sub;
    }

    if (!mongoose.Types.ObjectId.isValid(data.medicineId)) {
      const err = new Error('Invalid medicine ID format.');
      (err as any).status = 400;
      throw err;
    }

    const medicine = await Medicine.findOne({ _id: data.medicineId, active: true });
    if (!medicine) {
      const err = new Error('Medicine not found in active catalogue.');
      (err as any).status = 404;
      throw err;
    }

    // Deduplication check: existing active subscription for this medicine and customer
    const existing = await AlertSubscription.findOne({
      customerId: data.customerId,
      medicineId: data.medicineId,
      active: true,
    });

    if (existing) {
      const err = new Error('You already have an active restock alert for this medicine.');
      (err as any).status = 409;
      throw err;
    }

    const sub = new AlertSubscription({
      customerId: data.customerId,
      medicineId: data.medicineId,
      medicineName: medicine.brandName + ' (' + medicine.strength + ')',
      contactMethod: data.contactMethod,
      contactValue: data.contactValue.trim(),
      searchArea: data.searchArea.trim(),
      active: true,
    });

    await sub.save();
    return sub;
  }

  async getCustomerSubscriptions(customerId: string): Promise<IAlertSubscription[] | any[]> {
    assertDatabaseAvailable();
    if (useInMemoryFallback()) {
      const list: any[] = [];
      for (const sub of inMemorySubscriptions.values()) {
        if (String(sub.customerId) === String(customerId) && sub.active === true) {
          list.push(sub);
        }
      }
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      return list;
    }

    return execQuery<IAlertSubscription[]>(
      AlertSubscription.find({ customerId, active: true }).sort({ createdAt: -1 }),
      { lean: true }
    );
  }

  async cancelSubscription(customerId: string, subscriptionId: string): Promise<IAlertSubscription | any> {
    assertDatabaseAvailable();
    if (useInMemoryFallback()) {
      const sub = inMemorySubscriptions.get(subscriptionId);
      if (!sub || String(sub.customerId) !== String(customerId)) {
        const err = new Error('Alert subscription not found or access denied.');
        (err as any).status = 404;
        throw err;
      }
      sub.active = false;
      sub.status = 'cancelled';
      sub.updatedAt = new Date();
      return sub;
    }

    if (!mongoose.Types.ObjectId.isValid(subscriptionId)) {
      const err = new Error('Invalid subscription ID format.');
      (err as any).status = 400;
      throw err;
    }

    const sub = await AlertSubscription.findOne({ _id: subscriptionId, customerId });
    if (!sub) {
      const err = new Error('Alert subscription not found or access denied.');
      (err as any).status = 404;
      throw err;
    }

    sub.active = false;
    await sub.save();
    return sub;
  }

  async triggerRestockNotifications(
    medicineId: string,
    pharmacyInfo?: { pharmacyId?: string; pharmacyName?: string; pharmacyArea?: string }
  ): Promise<number> {
    const now = new Date();
    if (useInMemoryFallback()) {
      let count = 0;
      const notifiedCustomerIds = new Set<string>();
      let notifiedMedicineName = 'Medicine';
      for (const sub of inMemorySubscriptions.values()) {
        if (String(sub.medicineId) === String(medicineId) && sub.active === true && !sub.notifiedAt) {
          sub.notifiedAt = now;
          sub.status = 'notified';
          if (pharmacyInfo?.pharmacyId) sub.notifiedPharmacyId = pharmacyInfo.pharmacyId;
          if (pharmacyInfo?.pharmacyName) sub.notifiedPharmacyName = pharmacyInfo.pharmacyName;
          sub.updatedAt = now;
          if (sub.customerId) notifiedCustomerIds.add(String(sub.customerId));
          if (sub.medicineName) notifiedMedicineName = sub.medicineName;
          count += 1;
        }
      }
      if (notifiedCustomerIds.size > 0) {
        publishRealtimeEvent({
          event: 'restock_alert.triggered',
          resourceId: String(medicineId),
          resourceType: 'alert_subscription',
          data: {
            medicineId: String(medicineId),
            medicineName: notifiedMedicineName,
            pharmacyId: pharmacyInfo?.pharmacyId,
            pharmacyName: pharmacyInfo?.pharmacyName,
            pharmacyArea: pharmacyInfo?.pharmacyArea,
            notifiedAt: now.toISOString(),
          },
          target: {
            userIds: Array.from(notifiedCustomerIds),
          },
        });
      }
      return count;
    }

    if (!isDatabaseConnected() || !mongoose.Types.ObjectId.isValid(medicineId)) {
      return 0;
    }
    const matching = await AlertSubscription.find(
      { medicineId, active: true, notifiedAt: { $exists: false } }
    )
      .select('customerId medicineName')
      .lean()
      .catch(() => []);
    const updateSet: Record<string, unknown> = { notifiedAt: now };
    if (pharmacyInfo?.pharmacyId) updateSet.notifiedPharmacyId = pharmacyInfo.pharmacyId;
    if (pharmacyInfo?.pharmacyName) updateSet.notifiedPharmacyName = pharmacyInfo.pharmacyName;
    const res = await AlertSubscription.updateMany(
      { medicineId, active: true, notifiedAt: { $exists: false } },
      { $set: updateSet }
    );
    const modifiedCount = res.modifiedCount || 0;
    if (modifiedCount > 0 && matching.length > 0) {
      const customerIds = Array.from(
        new Set(matching.map((m: any) => String(m.customerId)).filter(Boolean))
      );
      if (customerIds.length > 0) {
        publishRealtimeEvent({
          event: 'restock_alert.triggered',
          resourceId: String(medicineId),
          resourceType: 'alert_subscription',
          data: {
            medicineId: String(medicineId),
            medicineName: (matching[0] as any)?.medicineName || 'Medicine',
            pharmacyId: pharmacyInfo?.pharmacyId,
            pharmacyName: pharmacyInfo?.pharmacyName,
            pharmacyArea: pharmacyInfo?.pharmacyArea,
            notifiedAt: now.toISOString(),
          },
          target: {
            userIds: customerIds,
          },
        });
      }
    }
    return modifiedCount;
  }

  /**
   * Marks matching active restock subscriptions as notified when a verified pharmacy
   * reports a medicine as 'available'. Safe and non-blocking in disconnected/test environments.
   */
  async notifyMatchingSubscriptionsForRestock(params: {
    medicineId: string;
    pharmacyId?: string;
    pharmacyName?: string;
    pharmacyArea?: string;
    status: string;
  }): Promise<number> {
    if (params.status !== 'available') return 0;

    if (useInMemoryFallback()) {
      return this.triggerRestockNotifications(params.medicineId, {
        pharmacyId: params.pharmacyId,
        pharmacyName: params.pharmacyName,
        pharmacyArea: params.pharmacyArea,
      });
    }

    if (!isDatabaseConnected()) return 0;
    if (!mongoose.Types.ObjectId.isValid(params.medicineId)) return 0;

    try {
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
      const medOid = new mongoose.Types.ObjectId(params.medicineId);
      const query = {
        medicineId: medOid,
        active: true,
        $or: [{ notifiedAt: null }, { notifiedAt: { $exists: false } }, { notifiedAt: { $lte: oneHourAgo } }],
      };
      const matching = await AlertSubscription.find(query)
        .select('customerId medicineName')
        .lean()
        .catch(() => []);
      const now = new Date();
      const updateSet: Record<string, unknown> = { notifiedAt: now };
      if (params.pharmacyId) updateSet.notifiedPharmacyId = params.pharmacyId;
      if (params.pharmacyName) updateSet.notifiedPharmacyName = params.pharmacyName;
      const res = await AlertSubscription.updateMany(query, {
        $set: updateSet,
      });
      const modifiedCount = res.modifiedCount || 0;
      if (modifiedCount > 0 && matching.length > 0) {
        const customerIds = Array.from(
          new Set(matching.map((m: any) => String(m.customerId)).filter(Boolean))
        );
        if (customerIds.length > 0) {
          publishRealtimeEvent({
            event: 'restock_alert.triggered',
            resourceId: String(params.medicineId),
            resourceType: 'alert_subscription',
            data: {
              medicineId: String(params.medicineId),
              medicineName: (matching[0] as any)?.medicineName || 'Medicine',
              pharmacyId: params.pharmacyId,
              pharmacyName: params.pharmacyName,
              pharmacyArea: params.pharmacyArea,
              notifiedAt: now.toISOString(),
            },
            target: {
              userIds: customerIds,
            },
          });
        }
      }
      return modifiedCount;
    } catch {
      return 0;
    }
  }
}

export const alertSubscriptionService = new AlertSubscriptionService();
