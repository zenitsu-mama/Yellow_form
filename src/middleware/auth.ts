import type { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  ensureSeeded,
  getOrCreateFirebaseUser,
  resolveSessionUser,
} from '../db/portal.ts';
import { CHRIST_EMAIL_REGEX } from '../lib/validation.ts';
import type { SessionUser, UserRole } from '../lib/types.ts';

declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
      firebaseUid?: string;
    }
  }
}

export const requireAuth = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication required: empty token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email ?? '').trim().toLowerCase();
    if (!email) {
      res.status(401).json({ error: 'Google account did not provide an email address.' });
      return;
    }

    await ensureSeeded();

    if (!CHRIST_EMAIL_REGEX.test(email)) {
      // Only explicitly allowlisted emails can bypass the @christuniversity.in domain lock
      const maybeAllowlisted = await resolveSessionUser(email, decoded.name);
      if (maybeAllowlisted.role === 'STUDENT') {
        res.status(403).json({
          error:
            'Only @christuniversity.in Google accounts are permitted on this portal. Please sign in with your university email.',
        });
        return;
      }
      await getOrCreateFirebaseUser(decoded.uid, email, decoded.name);
      req.firebaseUid = decoded.uid;
      req.user = maybeAllowlisted;
      next();
      return;
    }

    await getOrCreateFirebaseUser(decoded.uid, email, decoded.name);
    req.firebaseUid = decoded.uid;
    req.user = await resolveSessionUser(email, decoded.name);
    next();
  } catch (error) {
    console.error('Firebase ID token verification failed:', error);
    res.status(401).json({ error: 'Unauthorized: invalid or expired sign-in token.' });
  }
};

export function requireRoles(...allowed: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowed.includes(req.user.role)) {
      res.status(403).json({
        error: `Access denied. Required role: ${allowed.join(' or ')}.`,
      });
      return;
    }
    next();
  };
}
