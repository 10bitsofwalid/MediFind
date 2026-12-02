// src/app/authSession.ts
import type { Role } from '../types/pharmacy';
import type { User } from '../types/auth';
import { authService } from '../services/authService';

export const USER_TYPE_STORAGE_KEY = 'medifind_selected_user_type';

export function getStoredUserType(): Role | null {
  try {
    const saved = sessionStorage.getItem(USER_TYPE_STORAGE_KEY);
    if (saved === 'CUSTOMER' || saved === 'PHARMACY' || saved === 'ADMIN') {
      return saved;
    }
  } catch {
    // sessionStorage unavailable
  }
  return null;
}

export function resolveInitialAuthState(pathname: string): {
  user: User | null;
  token: string | null;
  selectedUserType: Role | null;
  isWelcomeOpen: boolean;
} {
  const token = authService.getToken();
  const user = token ? authService.getCurrentUser() : null;
  const sessionRole = getStoredUserType();

  // When entering the site root link, always require user-type selection unless
  // this tab already actively selected the Customer landing experience.
  const selectedUserType =
    pathname === '/' && sessionRole !== 'CUSTOMER' ? null : sessionRole;

  return {
    user,
    token,
    selectedUserType,
    isWelcomeOpen: !selectedUserType,
  };
}
