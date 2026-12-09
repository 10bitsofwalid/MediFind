// backend/src/controllers/userController.ts
import { Types } from 'mongoose';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { User } from '../models/User';
import bcrypt from 'bcrypt';
import { execQuery } from '../utils/queryHelpers';
import { invalidateUserAuthCache } from '../utils/authCache';
import { isDatabaseConnected } from '../config/database';
import { isFailClosedEnvironment } from '../config/env';
import {
  ensureDevInMemoryUsersSeeded,
  findInMemoryUserById,
  updateInMemoryUser,
} from './authController';
import {
  createPrivacyRequest,
  listMyPrivacyRequests,
} from '../services/privacyRequestService';
import { publishRealtimeEvent } from '../realtime/realtimeService';

function useInMemoryUserFallback(): boolean {
  return (
    !isDatabaseConnected() &&
    !isFailClosedEnvironment() &&
    process.env.NODE_ENV !== 'test' &&
    !process.env.JEST_WORKER_ID
  );
}

export const getProfile = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      });
      return;
    }

    let user: any;
    if (useInMemoryUserFallback()) {
      user = findInMemoryUserById(userId);
      if (!user) {
        await ensureDevInMemoryUsersSeeded();
        user = findInMemoryUserById(userId);
      }
    } else {
      user = await execQuery<any>(
        User.findById(userId),
        { select: '-passwordHash -password', lean: true }
      );
    }
    if (!user) {
      res.status(404).json({
        success: false,
        error: { code: 'USER_NOT_FOUND', message: 'User profile not found.' },
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        id: user._id || user.id,
        email: user.email,
        name: user.name,
        phone: user.phone,
        role: user.role,
        status: user.status,
        notificationPreferences: user.notificationPreferences || {
          emailAlerts: true,
          smsAlerts: false,
          restockAlerts: true,
          reservationReminders: true,
        },
        createdAt: user.createdAt,
      },
    });
  } catch (err) {
    next(err);
  }
};

export const updateProfile = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      });
      return;
    }
    const { name, phone, role, status, notificationPreferences } = req.body;

    // Security invariant: never allow role escalation or status changes via profile update
    if (role !== undefined || status !== undefined) {
      res.status(403).json({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Modifying account role or status is strictly forbidden.',
        },
      });
      return;
    }

    const updateFields: Record<string, any> = {};
    if (typeof name === 'string' && name.trim()) {
      if (name.trim().length < 2) {
        res.status(400).json({
          success: false,
          error: { code: 'VALIDATION_ERROR', message: 'Name must be at least 2 characters long.' },
        });
        return;
      }
      updateFields.name = name.trim();
    }
    if (typeof phone === 'string') {
      updateFields.phone = phone.trim();
    }
    if (notificationPreferences && typeof notificationPreferences === 'object') {
      updateFields.notificationPreferences = {
        emailAlerts: Boolean(notificationPreferences.emailAlerts),
        smsAlerts: Boolean(notificationPreferences.smsAlerts),
        restockAlerts: Boolean(notificationPreferences.restockAlerts),
        reservationReminders: Boolean(notificationPreferences.reservationReminders),
      };
    }

    let updatedUser: any;
    if (useInMemoryUserFallback()) {
      await ensureDevInMemoryUsersSeeded();
      updatedUser = updateInMemoryUser(userId, updateFields);
    } else {
      updatedUser = await User.findByIdAndUpdate(userId, updateFields, {
        new: true,
        runValidators: true,
      }).select('-passwordHash -password');
    }

    if (!updatedUser) {
      res.status(404).json({
        success: false,
        error: { code: 'USER_NOT_FOUND', message: 'User profile not found.' },
      });
      return;
    }

    publishRealtimeEvent({
      event: 'user_profile.updated',
      resourceId: String(userId),
      resourceType: 'account',
      data: {
        userId: String(userId),
        name: updatedUser.name,
        updatedAt: new Date().toISOString(),
      },
      target: {
        userIds: [String(userId)],
      },
    });

    res.status(200).json({
      success: true,
      data: {
        id: updatedUser._id || updatedUser.id,
        email: updatedUser.email,
        name: updatedUser.name,
        phone: updatedUser.phone,
        role: updatedUser.role,
        notificationPreferences: updatedUser.notificationPreferences,
      },
    });
  } catch (err) {
    next(err);
  }
};

export const changePassword = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      });
      return;
    }
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Both currentPassword and newPassword are required.',
        },
      });
      return;
    }

    if (newPassword.length < 6) {
      res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'New password must be at least 6 characters long.',
        },
      });
      return;
    }

    let user: any;
    if (useInMemoryUserFallback()) {
      user = findInMemoryUserById(userId);
      if (!user) {
        await ensureDevInMemoryUsersSeeded();
        user = findInMemoryUserById(userId);
      }
    } else {
      user = await User.findById(userId);
    }
    if (!user) {
      res.status(404).json({
        success: false,
        error: { code: 'USER_NOT_FOUND', message: 'User not found.' },
      });
      return;
    }

    const passwordHash = user.passwordHash || user.password || '';
    const isMatch = await bcrypt.compare(currentPassword, passwordHash);
    if (!isMatch) {
      res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Current password provided is incorrect.',
        },
      });
      return;
    }

    const salt = await bcrypt.genSalt(10);
    const nextHash = await bcrypt.hash(newPassword, salt);
    if (useInMemoryUserFallback()) {
      updateInMemoryUser(userId, { passwordHash: nextHash, password: nextHash });
    } else {
      user.passwordHash = nextHash;
      if (user.password !== undefined) {
        user.password = nextHash;
      }
      await user.save();
    }
    if (userId) invalidateUserAuthCache(userId);

    res.status(200).json({
      success: true,
      message: 'Password changed successfully.',
    });
  } catch (err) {
    next(err);
  }
};

export const submitMyPrivacyRequest = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      });
      return;
    }

    const user =
      isDatabaseConnected() && Types.ObjectId.isValid(String(userId))
        ? await execQuery<any>(User.findById(userId), { select: 'name email', lean: true })
        : findInMemoryUserById(String(userId));

    const created = await createPrivacyRequest({
      requesterId: String(userId),
      requesterName: user?.name || req.user?.name || 'Customer',
      requesterEmail: user?.email || req.user?.email || 'user@medifind.example',
      requestType: req.body?.requestType,
      notes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
    });

    publishRealtimeEvent({
      event: 'privacy_request.created',
      resourceId: created.id,
      resourceType: 'privacy_request',
      data: {
        requestId: created.id,
        requestType: created.requestType,
        status: created.status,
        requesterName: created.requesterName,
        submittedAt: created.submittedAt,
      },
      target: {
        roles: ['ADMIN'],
        userIds: [String(userId)],
      },
    });

    res.status(201).json({ success: true, data: created });
  } catch (err) {
    next(err);
  }
};

export const getMyPrivacyRequests = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      });
      return;
    }
    const items = await listMyPrivacyRequests(String(userId));
    res.status(200).json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
};
