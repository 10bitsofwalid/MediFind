// backend/src/services/authService.ts
import bcrypt from 'bcrypt';
import { User, UserRole } from '../models/User';
import { signToken } from '../utils/jwt';
import { assertDatabaseAvailable, isDatabaseConnected } from '../config/database';
import { isFailClosedEnvironment, normalizeNodeEnv } from '../config/env';
import { assertUserCanAuthenticate, isDemoAccount } from '../utils/accountSecurity';
import {
  createInMemoryUser,
  ensureDevDirectoryCustomerInDb,
  ensureDevInMemoryUsersSeeded,
  findInMemoryUserByEmail,
} from '../controllers/authController';

export interface RegisterDTO {
  email: string;
  password: string;
  name: string;
  phone?: string;
  role?: UserRole;
}

export interface LoginDTO {
  email: string;
  password: string;
}

export interface AuthResult {
  token: string;
  user: {
    id: string;
    email: string;
    name: string;
    phone?: string;
    role: UserRole;
  };
}

function useInMemoryAuthFallback(): boolean {
  return (
    !isDatabaseConnected() &&
    !isFailClosedEnvironment() &&
    normalizeNodeEnv(process.env.NODE_ENV) === 'development' &&
    !process.env.JEST_WORKER_ID
  );
}

export class AuthService {
  async register(data: RegisterDTO): Promise<AuthResult> {
    assertDatabaseAvailable();
    if (typeof data.email !== 'string' || typeof data.password !== 'string' || typeof data.name !== 'string') {
      const err = new Error('Email, password, and name are required.');
      (err as unknown as { status: number; code: string }).status = 400;
      (err as unknown as { status: number; code: string }).code = 'VALIDATION_ERROR';
      throw err;
    }

    const emailNormalized = data.email.trim().toLowerCase();
    const cleanName = data.name.trim();

    if (cleanName.length < 2) {
      const err = new Error('Full name must be at least 2 characters long.');
      (err as unknown as { status: number; code: string }).status = 400;
      (err as unknown as { status: number; code: string }).code = 'VALIDATION_ERROR';
      throw err;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalized)) {
      const err = new Error('Please enter a valid email address.');
      (err as unknown as { status: number; code: string }).status = 400;
      (err as unknown as { status: number; code: string }).code = 'VALIDATION_ERROR';
      throw err;
    }

    if (data.role !== undefined && data.role !== null && typeof data.role !== 'string') {
      const err = new Error('Invalid account role specified.');
      (err as unknown as { status: number; code: string }).status = 400;
      (err as unknown as { status: number; code: string }).code = 'VALIDATION_ERROR';
      throw err;
    }

    // Prevent public admin creation regardless of case or alias
    const rawRole = typeof data.role === 'string'
      ? data.role.trim().toUpperCase().replace(/[\s-]+/g, '_')
      : '';
    if (
      rawRole === 'ADMIN' ||
      rawRole === 'ADMINISTRATOR' ||
      rawRole === 'SUPER_ADMIN' ||
      rawRole === 'SUPERADMIN'
    ) {
      const err = new Error('Public registration for admin role is prohibited.');
      (err as unknown as { status: number }).status = 403;
      throw err;
    }

    let safeRole: UserRole = 'customer';
    if (!rawRole || rawRole === 'CUSTOMER' || rawRole === 'PATIENT') {
      safeRole = rawRole === 'CUSTOMER' ? 'CUSTOMER' : 'customer';
    } else if (rawRole === 'PHARMACY' || rawRole === 'PHARMACY_OWNER' || rawRole === 'OWNER') {
      safeRole = rawRole === 'PHARMACY' ? 'PHARMACY' : 'pharmacy_owner';
    } else {
      const err = new Error('Public registration for this role is prohibited.');
      (err as unknown as { status: number }).status = 403;
      throw err;
    }

    if (!data.password || data.password.length < 6) {
      const err = new Error('Password must be at least 6 characters long.');
      (err as unknown as { status: number }).status = 400;
      throw err;
    }

    const cleanPhone = typeof data.phone === 'string' && data.phone.trim() ? data.phone.trim() : undefined;
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(data.password, salt);

    if (useInMemoryAuthFallback()) {
      await ensureDevInMemoryUsersSeeded(emailNormalized);
      const existingMem = findInMemoryUserByEmail(emailNormalized);
      if (existingMem) {
        const err = new Error('An account with this email address already exists.');
        (err as unknown as { status: number }).status = 409;
        throw err;
      }

      const userId = `usr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const now = new Date();
      const memUser = createInMemoryUser({
        _id: userId,
        id: userId,
        name: cleanName,
        email: emailNormalized,
        phone: cleanPhone,
        password: passwordHash,
        passwordHash,
        role: safeRole,
        status: 'active',
        isSynthetic: false,
        isDemoData: false,
        tokenVersion: 0,
        createdAt: now,
        updatedAt: now,
      });

      const token = signToken({
        userId: memUser.id,
        email: memUser.email,
        name: memUser.name,
        role: memUser.role,
        isDemo: false,
        tokenVersion: 0,
      });

      return {
        token,
        user: {
          id: memUser.id,
          email: memUser.email,
          name: memUser.name,
          phone: memUser.phone,
          role: memUser.role,
        },
      };
    }

    const existing = await User.findOne({ email: emailNormalized });
    if (existing) {
      const err = new Error('An account with this email address already exists.');
      (err as unknown as { status: number }).status = 409;
      throw err;
    }

    const user = new User({
      email: emailNormalized,
      passwordHash,
      name: cleanName,
      phone: cleanPhone,
      role: safeRole,
      status: 'active',
      isSynthetic: false,
      isDemoData: false,
      tokenVersion: 0,
    });

    await user.save();

    const token = signToken({
      userId: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role,
      isDemo: false,
      tokenVersion: 0,
    });

    return {
      token,
      user: {
        id: user._id.toString(),
        email: user.email,
        name: user.name,
        phone: user.phone,
        role: user.role,
      },
    };
  }

  async login(data: LoginDTO): Promise<AuthResult> {
    assertDatabaseAvailable();
    if (typeof data.email !== 'string' || typeof data.password !== 'string') {
      const err = new Error('Invalid email or password.');
      (err as unknown as { status: number }).status = 401;
      throw err;
    }

    const emailNormalized = data.email.trim().toLowerCase();
    let user: any = null;

    if (useInMemoryAuthFallback()) {
      await ensureDevInMemoryUsersSeeded(emailNormalized);
      user = findInMemoryUserByEmail(emailNormalized);
    } else {
      user = await User.findOne({ email: emailNormalized });
      if (!user && isDatabaseConnected() && normalizeNodeEnv(process.env.NODE_ENV) === 'development' && !isFailClosedEnvironment()) {
        await ensureDevDirectoryCustomerInDb();
        user = await User.findOne({ email: emailNormalized });
      }
    }

    if (!user) {
      const err = new Error('Invalid email or password.');
      (err as unknown as { status: number }).status = 401;
      throw err;
    }

    const passwordHash = user.passwordHash || user.password || '';
    const isMatch = passwordHash ? await bcrypt.compare(data.password, passwordHash) : false;
    if (!isMatch) {
      const err = new Error('Invalid email or password.');
      (err as unknown as { status: number }).status = 401;
      throw err;
    }

    assertUserCanAuthenticate(user, normalizeNodeEnv(process.env.NODE_ENV));

    const userId = String(user.id || user._id);
    const token = signToken({
      userId,
      email: user.email,
      name: user.name,
      role: user.role,
      isDemo: isDemoAccount(user),
      tokenVersion: typeof user.tokenVersion === 'number' ? user.tokenVersion : 0,
    });

    return {
      token,
      user: {
        id: userId,
        email: user.email,
        name: user.name,
        phone: user.phone,
        role: user.role,
      },
    };
  }
}

export const authService = new AuthService();
