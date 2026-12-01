// backend/src/services/authService.ts
import bcrypt from 'bcrypt';
import { User, UserRole } from '../models/User';
import { signToken } from '../utils/jwt';
import { assertDatabaseAvailable } from '../config/database';
import { normalizeNodeEnv } from '../config/env';
import { assertUserCanAuthenticate, isDemoAccount } from '../utils/accountSecurity';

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

export class AuthService {
  async register(data: RegisterDTO): Promise<AuthResult> {
    assertDatabaseAvailable();
    const emailNormalized = data.email.trim().toLowerCase();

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

    const existing = await User.findOne({ email: emailNormalized });
    if (existing) {
      const err = new Error('An account with this email address already exists.');
      (err as unknown as { status: number }).status = 409;
      throw err;
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(data.password, salt);

    const user = new User({
      email: emailNormalized,
      passwordHash,
      name: data.name.trim(),
      phone: data.phone?.trim(),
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
    const emailNormalized = data.email.trim().toLowerCase();
    const user = await User.findOne({ email: emailNormalized });

    if (!user) {
      const err = new Error('Invalid email or password.');
      (err as unknown as { status: number }).status = 401;
      throw err;
    }

    const passwordHash = user.passwordHash || user.password || '';
    const isMatch = await bcrypt.compare(data.password, passwordHash);
    if (!isMatch) {
      const err = new Error('Invalid email or password.');
      (err as unknown as { status: number }).status = 401;
      throw err;
    }

    assertUserCanAuthenticate(user, normalizeNodeEnv(process.env.NODE_ENV));

    const token = signToken({
      userId: user._id.toString(),
      email: user.email,
      role: user.role,
      isDemo: isDemoAccount(user),
      tokenVersion: typeof user.tokenVersion === 'number' ? user.tokenVersion : 0,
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
}

export const authService = new AuthService();
