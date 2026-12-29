import type { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  DEFAULT_DEV_USER_EMAIL,
  DEV_USER_EMAIL_HEADER,
  isDevAuthBypassEnabled,
} from '../lib/dev-auth.ts';
import {
  ensureSeeded,
  getOrCreateFirebaseUser,
  resolveAuthAccount,
} from '../db/portal.ts';
import { CHRIST_EMAIL_REGEX } from '../lib/validation.ts';
import type { SessionUser, UserRole } from '../lib/types.ts';

const VERIFY_TIMEOUT_MS = 10_000;
const DB_TIMEOUT_MS = 30_000;

export const PORTAL_ALLOWED_ROLES: ReadonlySet<UserRole> = new Set<UserRole>([
  'CLUB_LEAD',
  'FACULTY_COORDINATOR',
  'ASSOCIATE_HOD',
  'DOC_OFFICE_ADMIN',
]);

const PORTAL_ROLE_REQUIRED_MSG =
  'Portal login is restricted to Club Leads, Faculty Coordinators, Associate HoD, and DoC Office Staff. To submit team details, please open the event invite link shared by your Club Lead.';

class StepTimeoutError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = 'StepTimeoutError';
    this.code = code;
  }
}

function withStepTimeout<T>(
  promise: Promise<T>,
  ms: number,
  code: string,
  message: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new StepTimeoutError(message, code));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
      firebaseUid?: string;
    }
  }
}

async function resolveIdentityFromRequest(
  req: Request,
  res: Response
): Promise<{ uid: string; email: string; name?: string; syncUsersTable: boolean } | null> {
  // Temporary reversible development bypass (hard-blocked when NODE_ENV === 'production')
  if (isDevAuthBypassEnabled()) {
    const headerVal = req.headers[DEV_USER_EMAIL_HEADER.toLowerCase()];
    const rawEmail = Array.isArray(headerVal) ? headerVal[0] : headerVal;
    const devEmail =
      typeof rawEmail === 'string' && rawEmail.trim().length > 0
        ? rawEmail.trim().toLowerCase()
        : DEFAULT_DEV_USER_EMAIL;

    console.info('[AUTH][DEV_BYPASS] Acting via header', {
      method: req.method,
      path: req.originalUrl,
      email: devEmail,
    });

    return {
      uid: `dev-bypass:${devEmail}`,
      email: devEmail,
      syncUsersTable: false,
    };
  }

  console.info('[AUTH] 1. Incoming request', {
    method: req.method,
    path: req.originalUrl,
    hasAuthHeader: Boolean(req.headers.authorization),
  });

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    console.warn('[AUTH] 5. Error/Timeout: missing Bearer header');
    res.status(401).json({
      error: 'Authentication required. Please sign in with Google.',
      code: 'AUTH_MISSING_TOKEN',
    });
    return null;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    console.warn('[AUTH] 5. Error/Timeout: empty Bearer token');
    res.status(401).json({
      error: 'Authentication required: empty sign-in token.',
      code: 'AUTH_EMPTY_TOKEN',
    });
    return null;
  }

  try {
    const decoded = await withStepTimeout(
      adminAuth.verifyIdToken(token),
      VERIFY_TIMEOUT_MS,
      'AUTH_VERIFY_TIMEOUT',
      `Server timed out after ${Math.round(VERIFY_TIMEOUT_MS / 1000)}s while verifying your Google ID token.`
    );
    console.info('[AUTH] 2. Firebase ID token verified', {
      uid: decoded.uid,
      email: decoded.email ?? null,
    });
    return {
      uid: decoded.uid,
      email: decoded.email ?? '',
      name: decoded.name,
      syncUsersTable: true,
    };
  } catch (error) {
    if (error instanceof StepTimeoutError) {
      console.error('[AUTH] 5. Error/Timeout (verifyIdToken timeout):', error.message);
      res.status(504).json({ error: error.message, code: error.code });
      return null;
    }
    const errCode =
      error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
        ? error.code
        : 'TOKEN_INVALID';
    console.error('[AUTH] 5. Error/Timeout (verifyIdToken failed):', { errCode });
    res.status(401).json({
      error: `Unauthorized: invalid or expired Google sign-in token [${errCode}].`,
      code: 'TOKEN_INVALID',
    });
    return null;
  }
}

async function resolveAndAttachUser(
  req: Request,
  res: Response,
  next: NextFunction,
  identity: { uid: string; email: string; name?: string; syncUsersTable: boolean },
  options: { requirePortalRole: boolean }
): Promise<void> {
  const email = identity.email.trim().toLowerCase();
  if (!email) {
    console.warn('[AUTH] 5. Error/Timeout: missing email identity');
    res.status(401).json({
      error: 'Google account did not provide an email address.',
      code: 'NO_EMAIL',
    });
    return;
  }

  try {
    await withStepTimeout(
      ensureSeeded(),
      DB_TIMEOUT_MS,
      'DATABASE_TIMEOUT',
      `Cloud SQL timed out after ${Math.round(DB_TIMEOUT_MS / 1000)}s while preparing portal data.`
    );

    const resolved = await withStepTimeout(
      resolveAuthAccount(email, identity.name),
      DB_TIMEOUT_MS,
      'DATABASE_TIMEOUT',
      `Cloud SQL timed out after ${Math.round(DB_TIMEOUT_MS / 1000)}s while checking users_roles.`
    );

    const isChristEmail = CHRIST_EMAIL_REGEX.test(email);
    const hasPortalRole =
      resolved.isAllowlisted &&
      !resolved.isRevoked &&
      PORTAL_ALLOWED_ROLES.has(resolved.user.role);

    console.info('[AUTH] 3. Domain/allowlist checked', {
      email,
      isChristEmail,
      isAllowlisted: resolved.isAllowlisted,
      isRevoked: resolved.isRevoked,
      role: resolved.user.role,
      requirePortalRole: options.requirePortalRole,
      devBypass: !identity.syncUsersTable,
    });

    if (options.requirePortalRole) {
      if (resolved.isRevoked) {
        console.warn('[AUTH] 5. Error/Timeout: role revoked in users_roles', { email });
        res.status(403).json({
          error: `Access revoked: your account (${email}) is marked inactive in users_roles. Contact the DoC Office Admin.`,
          code: 'ROLE_REVOKED',
        });
        return;
      }

      if (!isChristEmail && !hasPortalRole) {
        console.warn('[AUTH] 5. Error/Timeout: non-@christuniversity.in account rejected', { email });
        res.status(403).json({
          error: `Access denied for ${email}. Only @christuniversity.in Google accounts (or explicitly allowlisted roles in users_roles) are permitted on this portal.`,
          code: 'DOMAIN_RESTRICTED',
        });
        return;
      }

      if (!hasPortalRole) {
        console.warn('[AUTH] 5. Error/Timeout: portal role required', {
          email,
          role: resolved.user.role,
          isAllowlisted: resolved.isAllowlisted,
        });
        res.status(403).json({
          error: PORTAL_ROLE_REQUIRED_MSG,
          code: 'PORTAL_ROLE_REQUIRED',
        });
        return;
      }
    } else {
      // Invite link (/join/:token) gate: ANY verified @christuniversity.in account is allowed
      if (!isChristEmail) {
        console.warn('[AUTH] 5. Error/Timeout: invite link non-@christuniversity.in rejected', {
          email,
        });
        res.status(403).json({
          error: `Only verified @christuniversity.in accounts can access the event invite link. Current account: ${email}.`,
          code: 'DOMAIN_RESTRICTED',
        });
        return;
      }
    }

    if (identity.syncUsersTable) {
      await withStepTimeout(
        getOrCreateFirebaseUser(identity.uid, email, identity.name),
        DB_TIMEOUT_MS,
        'DATABASE_TIMEOUT',
        `Cloud SQL timed out after ${Math.round(DB_TIMEOUT_MS / 1000)}s while syncing your user profile.`
      );
    }

    console.info('[AUTH] 4. Cloud SQL user synced & role resolved', {
      uid: identity.uid,
      email,
      role: resolved.user.role,
    });

    req.firebaseUid = identity.uid;
    req.user = resolved.user;
    next();
  } catch (error) {
    if (error instanceof StepTimeoutError) {
      console.error('[AUTH] 5. Error/Timeout (Cloud SQL timeout):', error.message);
      res.status(504).json({ error: error.message, code: error.code });
      return;
    }
    const errMsg = error instanceof Error ? error.message : 'Unexpected database error.';
    console.error('[AUTH] 5. Error/Timeout (Cloud SQL error):', errMsg);
    res.status(500).json({
      error: 'Database error while verifying your account role in Cloud SQL. Please try again shortly.',
      code: 'DATABASE_ERROR',
    });
  }
}

/**
 * Main Portal Auth Middleware — strictly restricted to the 4 working roles:
 * CLUB_LEAD, FACULTY_COORDINATOR, ASSOCIATE_HOD, DOC_OFFICE_ADMIN.
 */
export const requireAuth = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const identity = await resolveIdentityFromRequest(req, res);
  if (!identity) return;
  await resolveAndAttachUser(req, res, next, identity, { requirePortalRole: true });
};

/**
 * Invite Link Auth Middleware — allows ANY verified @christuniversity.in account
 * (even if NOT in users_roles) to open and submit multi-row team entries on /join/:token.
 */
export const requireChristAccount = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const identity = await resolveIdentityFromRequest(req, res);
  if (!identity) return;
  await resolveAndAttachUser(req, res, next, identity, { requirePortalRole: false });
};

export function requireRoles(...allowed: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
      return;
    }
    if (!allowed.includes(req.user.role)) {
      res.status(403).json({
        error: `Access denied. Required role: ${allowed.join(' or ')}.`,
        code: 'INSUFFICIENT_ROLE',
      });
      return;
    }
    next();
  };
}
