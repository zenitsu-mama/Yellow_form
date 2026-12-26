import type { UserRole } from './types';

export const DEV_USER_EMAIL_HEADER = 'X-Dev-User-Email';
export const DEV_USER_STORAGE_KEY = 'doc_portal_dev_user_email';
export const DEFAULT_DEV_USER_EMAIL = 'doc.office@christuniversity.in';

export interface DevAccountOption {
  email: string;
  fullName: string;
  role: UserRole;
  roleLabel: string;
  clubLabel?: string;
}

/**
 * One seeded @christuniversity.in account per working portal role (4 roles only).
 * STUDENT is intentionally excluded from the main portal login & Role Switcher;
 * volunteers still access /join/[inviteToken] directly with any @christuniversity.in account.
 */
export const DEV_ROLE_PRESETS: DevAccountOption[] = [
  {
    email: 'analytica.lead@christuniversity.in',
    fullName: 'Riya Sharma',
    role: 'CLUB_LEAD',
    roleLabel: 'CLUB_LEAD',
    clubLabel: 'DoC Analytica',
  },
  {
    email: 'arjun.menon@christuniversity.in',
    fullName: 'Prof. Arjun Menon',
    role: 'FACULTY_COORDINATOR',
    roleLabel: 'FACULTY_COORDINATOR',
    clubLabel: 'Analytica · CUCA',
  },
  {
    email: 'anusha.iyer@christuniversity.in',
    fullName: 'Dr. Anusha Srinivasan Iyer',
    role: 'ASSOCIATE_HOD',
    roleLabel: 'ASSOCIATE_HOD',
  },
  {
    email: 'doc.office@christuniversity.in',
    fullName: 'Savitha Rao',
    role: 'DOC_OFFICE_ADMIN',
    roleLabel: 'DOC_OFFICE_ADMIN',
  },
];

/**
 * Additional seeded club-scoped accounts so teammates can switch clubs without leaving the banner.
 */
export const DEV_CLUB_LEAD_ACCOUNTS: DevAccountOption[] = [
  {
    email: 'analytica.lead@christuniversity.in',
    fullName: 'Riya Sharma',
    role: 'CLUB_LEAD',
    roleLabel: 'CLUB_LEAD',
    clubLabel: 'DoC Analytica',
  },
  {
    email: 'docmun.lead@christuniversity.in',
    fullName: 'Kabir Verma',
    role: 'CLUB_LEAD',
    roleLabel: 'CLUB_LEAD',
    clubLabel: 'DOCMUN Society',
  },
  {
    email: 'cuca.lead@christuniversity.in',
    fullName: 'Nisha Krishnan',
    role: 'CLUB_LEAD',
    roleLabel: 'CLUB_LEAD',
    clubLabel: 'CUCA',
  },
];

export const DEV_FACULTY_ACCOUNTS: DevAccountOption[] = [
  {
    email: 'arjun.menon@christuniversity.in',
    fullName: 'Prof. Arjun Menon',
    role: 'FACULTY_COORDINATOR',
    roleLabel: 'FACULTY_COORDINATOR',
    clubLabel: 'Analytica · CUCA',
  },
  {
    email: 'meera.nair@christuniversity.in',
    fullName: 'Dr. Meera Nair',
    role: 'FACULTY_COORDINATOR',
    roleLabel: 'FACULTY_COORDINATOR',
    clubLabel: 'Analytica · DOCMUN',
  },
  {
    email: 'rohan.kulkarni@christuniversity.in',
    fullName: 'Prof. Rohan Kulkarni',
    role: 'FACULTY_COORDINATOR',
    roleLabel: 'FACULTY_COORDINATOR',
    clubLabel: 'Analytica · DOCMUN',
  },
];

export const ALL_DEV_ACCOUNTS: DevAccountOption[] = [
  ...DEV_ROLE_PRESETS.filter((a) => a.role !== 'CLUB_LEAD' && a.role !== 'FACULTY_COORDINATOR'),
  ...DEV_CLUB_LEAD_ACCOUNTS,
  ...DEV_FACULTY_ACCOUNTS,
];

function isValidDevEmail(email: string | null | undefined): email is string {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return ALL_DEV_ACCOUNTS.some((a) => a.email === normalized);
}

/**
 * Single reversible flag for both Node.js server and Vite browser runtime.
 * - Defaults to `true` in non-production dev workspaces.
 * - Set `DEV_AUTH_BYPASS=false` to immediately restore real Firebase Google Sign-In.
 * - Hard-blocked whenever NODE_ENV === 'production' (or Vite PROD build) unless
 *   ALLOW_DEV_AUTH_BYPASS_IN_PROD='true' (or VITE_ALLOW_DEV_AUTH_BYPASS_IN_PROD='true') is explicitly set.
 */
export function isDevAuthBypassEnabled(): boolean {
  // Server-side (Node.js)
  if (typeof window === 'undefined' && typeof process !== 'undefined' && process.env) {
    const isProd = process.env.NODE_ENV === 'production';
    const allowInProd = process.env.ALLOW_DEV_AUTH_BYPASS_IN_PROD === 'true';
    const flag = process.env.DEV_AUTH_BYPASS;
    return flag !== 'false' && (!isProd || allowInProd);
  }

  // Client-side (Vite browser runtime)
  const metaEnv = (import.meta as ImportMeta & { env?: Record<string, string | boolean | undefined> }).env;
  const isProd = Boolean(metaEnv?.PROD);
  const allowInProd = metaEnv?.VITE_ALLOW_DEV_AUTH_BYPASS_IN_PROD === 'true';
  const viteFlag = metaEnv?.VITE_DEV_AUTH_BYPASS;

  const injected =
    typeof globalThis !== 'undefined' &&
    '__DEV_AUTH_BYPASS__' in globalThis
      ? Boolean((globalThis as { __DEV_AUTH_BYPASS__?: boolean }).__DEV_AUTH_BYPASS__)
      : true;

  if (viteFlag === 'false' || !injected) {
    return false;
  }
  return !isProd || allowInProd;
}

export function getDevUserEmail(): string {
  if (typeof window === 'undefined') {
    return DEFAULT_DEV_USER_EMAIL;
  }
  try {
    const stored = window.sessionStorage.getItem(DEV_USER_STORAGE_KEY);
    if (isValidDevEmail(stored)) {
      return stored.trim().toLowerCase();
    }
    // Automatically clear stale non-portal entries (e.g., removed STUDENT test account)
    if (stored !== null) {
      window.sessionStorage.removeItem(DEV_USER_STORAGE_KEY);
    }
  } catch {
    // sessionStorage unavailable
  }
  return DEFAULT_DEV_USER_EMAIL;
}

export function setDevUserEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  const next = isValidDevEmail(normalized) ? normalized : DEFAULT_DEV_USER_EMAIL;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(DEV_USER_STORAGE_KEY, next);
    } catch {
      // sessionStorage unavailable
    }
  }
  return next;
}

export function clearDevUserEmail(): void {
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(DEV_USER_STORAGE_KEY);
    } catch {
      // sessionStorage unavailable
    }
  }
}

export function findDevAccount(email: string): DevAccountOption {
  const normalized = email.trim().toLowerCase();
  return (
    ALL_DEV_ACCOUNTS.find((a) => a.email === normalized) ??
    DEV_ROLE_PRESETS.find((a) => a.email === DEFAULT_DEV_USER_EMAIL)!
  );
}
