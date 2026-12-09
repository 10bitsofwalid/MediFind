// backend/src/controllers/authController.ts
// Merged: main (pharmacy-ops handlers) + Jawad (customer auth handlers)
// Exports all named exports needed by both server.ts (main) and app.ts (Jawad)

import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import { User } from '../models/User';
import { authService } from '../services/authService';
import { getJwtSecret, isFailClosedEnvironment, normalizeNodeEnv } from '../config/env';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';
import { AuthorizationError } from '../auth/ownership';
import { assertUserCanAuthenticate, isDemoAccount } from '../utils/accountSecurity';
import { DEV_DIRECTORY_USERS } from '../fixtures/directorySeedFixtures';

const inMemoryUsers = new Map<string, any>();

function isConnected(): boolean {
  return isDatabaseConnected();
}

export function findInMemoryUserById(userId: string): any | null {
  for (const u of inMemoryUsers.values()) {
    if (String(u.id || u._id) === String(userId)) {
      return u;
    }
  }
  return null;
}

export function findInMemoryUserByEmail(email: string): any | null {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  return inMemoryUsers.get(cleanEmail) || null;
}

export function createInMemoryUser(userObj: Record<string, any>): any {
  const cleanEmail = String(userObj.email || '').trim().toLowerCase();
  inMemoryUsers.set(cleanEmail, userObj);
  return userObj;
}

export function updateInMemoryUser(userId: string, updates: Record<string, any>): any | null {
  for (const [email, u] of inMemoryUsers.entries()) {
    if (String(u.id || u._id) === String(userId)) {
      const updated = { ...u, ...updates, updatedAt: new Date() };
      inMemoryUsers.set(email, updated);
      return updated;
    }
  }
  return null;
}

export function getInMemoryUsersCount(): number {
  let count = 0;
  for (const u of inMemoryUsers.values()) {
    if (u.status !== 'disabled') {
      count += 1;
    }
  }
  return count;
}

export async function ensureDevInMemoryUsersSeeded(targetEmail?: string): Promise<void> {
  if (normalizeNodeEnv(process.env.NODE_ENV) !== 'development' || isFailClosedEnvironment()) {
    return;
  }
  const cleanTarget = targetEmail ? targetEmail.trim().toLowerCase() : '';
  const defaultAdminEmail = (process.env.DEV_DEFAULT_ADMIN_EMAIL || 'admin@medifind.bd').trim().toLowerCase();
  if (!cleanTarget || cleanTarget === defaultAdminEmail) {
    await ensureDefaultDevAdmin();
  }
  await ensureDevDirectoryUsers();
}

/**
 * Ensures the configured local development administrator account exists when running
 * in `development` mode (both in-memory fallback and connected MongoDB dev databases).
 * Strictly disabled in `test`, `staging`, and `production`.
 */
export async function ensureDefaultDevAdmin(): Promise<void> {
  if (normalizeNodeEnv(process.env.NODE_ENV) !== 'development' || isFailClosedEnvironment()) {
    return;
  }
  if ((process.env.SEED_DEV_DEFAULT_ADMIN || '').trim().toLowerCase() === 'false') {
    return;
  }

  const email = (process.env.DEV_DEFAULT_ADMIN_EMAIL || 'admin@medifind.bd').trim().toLowerCase();
  const password = process.env.DEV_DEFAULT_ADMIN_PASSWORD || '123-456';
  if (!email || !password) return;

  const passwordHash = await bcrypt.hash(password, 10);
  const now = new Date();

  if (isConnected()) {
    const existing = await User.findOne({ email });
    if (!existing) {
      await User.create({
        name: 'MediFind Administrator',
        email,
        password: passwordHash,
        passwordHash,
        role: 'ADMIN',
        status: 'active',
        isSynthetic: false,
        isDemoData: false,
        demoSeedBatchId: null,
        demoExpiresAt: null,
        tokenVersion: 0,
        createdAt: now,
        updatedAt: now,
      });
    } else {
      await User.updateOne(
        { _id: existing._id },
        {
          $set: {
            role: 'ADMIN',
            status: 'active',
            password: passwordHash,
            passwordHash,
            updatedAt: now,
          },
        }
      );
    }
    await ensureDevDirectoryCustomerInDb();
    return;
  }

  if (!inMemoryUsers.has(email)) {
    const passwordHash = await bcrypt.hash(password, 10);
    inMemoryUsers.set(email, {
      _id: 'dev_admin_medifind_bd',
      id: 'dev_admin_medifind_bd',
      name: 'MediFind Administrator',
      email,
      password: passwordHash,
      passwordHash,
      role: 'ADMIN',
      status: 'active',
      isSynthetic: false,
      isDemoData: false,
      tokenVersion: 0,
      createdAt: now,
      updatedAt: now,
    });
  }

  await ensureDevDirectoryUsers();
}

let devDirectoryUsersSeeded = false;

export async function ensureDevDirectoryCustomerInDb(): Promise<void> {
  if (normalizeNodeEnv(process.env.NODE_ENV) !== 'development' || isFailClosedEnvironment()) {
    return;
  }
  if (!isConnected()) return;

  const devCustomers = DEV_DIRECTORY_USERS.filter((u) => u.role === 'CUSTOMER');
  const now = new Date();
  await Promise.all(
    devCustomers.map(async (seedUser) => {
      const cleanEmail = seedUser.email.trim().toLowerCase();
      const existing = await User.findOne({ email: cleanEmail }).lean();
      if (existing) return;
      const hash = await bcrypt.hash(seedUser.password, 10);
      await User.create({
        name: seedUser.name,
        email: cleanEmail,
        phone: seedUser.phone,
        password: hash,
        passwordHash: hash,
        role: seedUser.role,
        status: 'active',
        isSynthetic: false,
        isDemoData: true,
        tokenVersion: 0,
        createdAt: now,
        updatedAt: now,
      });
    })
  );
}

/**
 * Populates the 15 development pharmacy owner accounts and demo customer account
 * in the local development in-memory store (strictly disabled in test/staging/production).
 */
export async function ensureDevDirectoryUsers(): Promise<void> {
  if (normalizeNodeEnv(process.env.NODE_ENV) !== 'development' || isFailClosedEnvironment()) {
    return;
  }
  if (devDirectoryUsersSeeded) return;
  devDirectoryUsersSeeded = true;

  const now = new Date();
  await Promise.all(
    DEV_DIRECTORY_USERS.map(async (seedUser) => {
      const cleanEmail = seedUser.email.trim().toLowerCase();
      if (inMemoryUsers.has(cleanEmail)) return;
      const hash = await bcrypt.hash(seedUser.password, 10);
      inMemoryUsers.set(cleanEmail, {
        _id: seedUser.id,
        id: seedUser.id,
        name: seedUser.name,
        email: cleanEmail,
        phone: seedUser.phone,
        password: hash,
        passwordHash: hash,
        role: seedUser.role,
        status: 'active',
        pharmacyId: seedUser.pharmacyId,
        isSynthetic: false,
        isDemoData: true,
        tokenVersion: 0,
        createdAt: now,
        updatedAt: now,
      });
    })
  );
}

function resolveRole(roleRaw: unknown): 'CUSTOMER' | 'PHARMACY' | 'ADMIN' | 'INVALID' {
  if (roleRaw === undefined || roleRaw === null) return 'PHARMACY';
  if (typeof roleRaw !== 'string') return 'INVALID';
  if (!roleRaw.trim()) return 'PHARMACY';
  const cleaned = roleRaw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (cleaned === 'CUSTOMER' || cleaned === 'PATIENT') return 'CUSTOMER';
  if (cleaned === 'ADMIN' || cleaned === 'ADMINISTRATOR' || cleaned === 'SUPER_ADMIN' || cleaned === 'SUPERADMIN') {
    return 'ADMIN';
  }
  if (cleaned === 'PHARMACY' || cleaned === 'PHARMACY_OWNER' || cleaned === 'OWNER') {
    return 'PHARMACY';
  }
  return 'ADMIN';
}

// ============================================================================
// main's pharmacy-ops handlers (registerHandler, loginHandler, etc.)
// ============================================================================

export async function registerHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    assertDatabaseAvailable();
    const { name, email, password, phone, role } = req.body || {};

    const fields: Record<string, string> = {};
    if (!name || typeof name !== 'string' || !name.trim()) {
      fields.name = 'Full name is required.';
    } else if (name.trim().length < 2) {
      fields.name = 'Full name must be at least 2 characters.';
    }
    if (!email || typeof email !== 'string' || !email.trim()) {
      fields.email = 'Email address is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      fields.email = 'Enter a valid email address.';
    }
    if (!password || typeof password !== 'string' || password.length < 6) {
      fields.password = 'Password must be at least 6 characters.';
    }
    if (phone !== undefined && phone !== null && typeof phone !== 'string') {
      fields.phone = 'Enter a valid phone number.';
    }

    if (Object.keys(fields).length > 0) {
      res.status(422).json({
        error: { code: 'VALIDATION_ERROR', message: Object.values(fields)[0], fields },
      });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();
    const cleanPhone = typeof phone === 'string' && phone.trim() ? phone.trim() : undefined;
    const resolvedRole = resolveRole(role);

    if (resolvedRole === 'INVALID') {
      res.status(422).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid account role specified.',
          fields: { role: 'Invalid account role specified.' },
        },
      });
      return;
    }

    if (resolvedRole === 'ADMIN') {
      res.status(403).json({
        error: {
          code: 'FORBIDDEN_ROLE',
          message: 'Administrator accounts cannot be created via public registration.',
        },
      });
      return;
    }

    let existingUser: any = null;
    if (isConnected()) {
      existingUser = await User.findOne({ email: cleanEmail }).lean();
    } else {
      assertDatabaseAvailable();
      await ensureDevInMemoryUsersSeeded(cleanEmail);
      existingUser = inMemoryUsers.get(cleanEmail);
    }

    if (existingUser) {
      res.status(409).json({
        error: {
          code: 'DUPLICATE_EMAIL',
          message: 'An account with this email address already exists.',
          fields: { email: 'An account with this email address already exists.' },
        },
      });
      return;
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    let userId = `usr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const now = new Date();

    const userObj = {
      _id: userId,
      id: userId,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      password: hashedPassword,
      passwordHash: hashedPassword,
      role: resolvedRole,
      status: 'active' as const,
      isSynthetic: false,
      isDemoData: false,
      tokenVersion: 0,
      createdAt: now,
      updatedAt: now,
    };

    if (isConnected()) {
      const { _id, ...restUser } = userObj;
      const doc = new User({
        ...(Types.ObjectId.isValid(userId) ? { _id: new Types.ObjectId(userId) } : {}),
        ...restUser,
      });
      const saved = await doc.save();
      userId = saved._id.toString();
    } else {
      assertDatabaseAvailable();
      inMemoryUsers.set(cleanEmail, userObj);
    }

    const token = jwt.sign(
      {
        userId,
        id: userId,
        role: resolvedRole,
        email: cleanEmail,
        name: cleanName,
        isDemo: false,
        tokenVersion: 0,
      },
      getJwtSecret(),
      { expiresIn: '7d' }
    );

    const safeUser = {
      id: userId, name: cleanName, email: cleanEmail,
      phone: cleanPhone, role: resolvedRole, status: 'active',
    };

    res.status(201).json({ token, user: safeUser, data: { token, user: safeUser } });
  } catch (err: any) {
    if (err && typeof err === 'object' && err.code === 11000) {
      res.status(409).json({
        error: {
          code: 'DUPLICATE_EMAIL',
          message: 'An account with this email address already exists.',
          fields: { email: 'An account with this email address already exists.' },
        },
      });
      return;
    }
    next(err);
  }
}

export async function loginHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    assertDatabaseAvailable();
    const { email, password } = req.body || {};

    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      res.status(401).json({
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email address or password.' },
      });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();

    let user: any = null;
    if (isConnected()) {
      user = await User.findOne({ email: cleanEmail });
      if (!user && normalizeNodeEnv(process.env.NODE_ENV) === 'development' && !isFailClosedEnvironment()) {
        await ensureDevDirectoryCustomerInDb();
        user = await User.findOne({ email: cleanEmail });
      }
    } else {
      assertDatabaseAvailable();
      if (normalizeNodeEnv(process.env.NODE_ENV) === 'development' && !inMemoryUsers.has(cleanEmail)) {
        if (cleanEmail === (process.env.DEV_DEFAULT_ADMIN_EMAIL || 'admin@medifind.bd').trim().toLowerCase()) {
          await ensureDefaultDevAdmin();
        } else {
          await ensureDevDirectoryUsers();
        }
      }
      user = inMemoryUsers.get(cleanEmail);
    }

    if (!user) {
      res.status(401).json({
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email address or password.' },
      });
      return;
    }

    const passwordHash = user.password || user.passwordHash;
    const passwordMatch = passwordHash ? await bcrypt.compare(String(password), passwordHash) : false;
    if (!passwordMatch) {
      res.status(401).json({
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email address or password.' },
      });
      return;
    }

    try {
      assertUserCanAuthenticate(user, normalizeNodeEnv(process.env.NODE_ENV));
    } catch (authErr) {
      if (authErr instanceof AuthorizationError) {
        res.status(authErr.status).json(authErr.toJSON());
        return;
      }
      throw authErr;
    }

    const userId = String(user.id || user._id);
    const token = jwt.sign(
      {
        userId,
        id: userId,
        role: user.role,
        email: user.email,
        name: user.name,
        isDemo: isDemoAccount(user),
        tokenVersion: typeof user.tokenVersion === 'number' ? user.tokenVersion : 0,
      },
      getJwtSecret(),
      { expiresIn: '7d' }
    );

    const safeUser = {
      id: userId, name: user.name, email: user.email, phone: user.phone,
      role: user.role, status: user.status || 'active',
      pharmacyId: user.pharmacyId ? String(user.pharmacyId) : undefined,
    };

    res.status(200).json({ token, user: safeUser, data: { token, user: safeUser } });
  } catch (err) {
    next(err);
  }
}

export async function logoutHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    res.status(200).json({ data: { message: 'Signed out successfully.' } });
  } catch (err) {
    next(err);
  }
}

export async function meHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    assertDatabaseAvailable();
    const userId = req.user!.userId;
    let user: any = null;

    if (isConnected()) {
      if (Types.ObjectId.isValid(userId)) {
        user = await User.findById(userId).lean();
      }
    } else {
      assertDatabaseAvailable();
      await ensureDevInMemoryUsersSeeded();
      for (const u of inMemoryUsers.values()) {
        if (String(u.id || u._id) === userId) { user = u; break; }
      }
    }

    if (isFailClosedEnvironment() && !user) {
      res.status(404).json({
        error: { code: 'USER_NOT_FOUND', message: 'User profile not found.' },
      });
      return;
    }

    if (user) {
      assertUserCanAuthenticate(user, normalizeNodeEnv(process.env.NODE_ENV));
    }

    const fallbackName =
      req.user!.role === 'CUSTOMER'
        ? 'Customer'
        : req.user!.role === 'ADMIN'
        ? 'Administrator'
        : 'Owner User';

    const safeUser = {
      id: userId,
      name: user?.name || req.user?.name || fallbackName,
      email: user?.email || req.user?.email || 'user@medifind.example',
      phone: user?.phone,
      role: req.user!.role,
      status: user?.status || 'active',
      pharmacyId: user?.pharmacyId ? String(user.pharmacyId) : undefined,
    };

    res.status(200).json({ user: safeUser, data: { user: safeUser } });
  } catch (err) {
    next(err);
  }
}

// ============================================================================
// Jawad's customer auth handlers (register, login, logout)
// These delegate to authService which uses passwordHash convention
// ============================================================================

export const register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    assertDatabaseAvailable();
    const { email, password, name, phone, role } = req.body || {};
    if (
      typeof email !== 'string' ||
      typeof password !== 'string' ||
      typeof name !== 'string' ||
      !email.trim() ||
      !password ||
      !name.trim()
    ) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Email, password, and name are required.' },
      });
      return;
    }

    const result = await authService.register({ email, password, name, phone, role });
    res.status(201).json({ success: true, data: result });
  } catch (err: unknown) {
    const error = err as { status?: number; code?: string; message?: string };
    if (error.status) {
      res.status(error.status).json({
        success: false,
        error: {
          code:
            error.code ||
            (error.status === 409 ? 'EMAIL_EXISTS' : error.status === 403 ? 'FORBIDDEN' : 'BAD_REQUEST'),
          message: error.message,
        },
      });
      return;
    }
    next(err);
  }
};

export const login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    assertDatabaseAvailable();
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Email and password are required.' },
      });
      return;
    }

    const result = await authService.login({ email, password });
    res.status(200).json({ success: true, data: result });
  } catch (err: unknown) {
    const error = err as { status?: number; code?: string; message?: string };
    if (error.status) {
      res.status(error.status).json({
        success: false,
        error: {
          code: error.code || (error.status === 403 ? 'ACCOUNT_BLOCKED' : 'INVALID_CREDENTIALS'),
          message: error.message,
        },
      });
      return;
    }
    next(err);
  }
};

export const logout = async (_req: Request, res: Response): Promise<void> => {
  res.status(200).json({ success: true, message: 'Logged out successfully.' });
};
