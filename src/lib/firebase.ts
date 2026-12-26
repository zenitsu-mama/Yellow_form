import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type User } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const AUTH_TIMEOUT_MS = 10_000;

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export class AuthFlowError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = 'AuthFlowError';
    this.code = code;
  }
}

export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  code: string,
  message: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new AuthFlowError(message, code));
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

function getErrorCode(err: unknown): string | null {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return null;
}

export function formatFirebaseAuthError(err: unknown): string {
  const code = getErrorCode(err);
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `Domain not authorized for Google Sign-In (${host}) [auth/unauthorized-domain]. Add this preview domain under Firebase Console -> Authentication -> Settings -> Authorized domains.`;
  }
  if (code === 'auth/popup-blocked') {
    return 'Google Sign-In popup was blocked by your browser or iframe sandbox [auth/popup-blocked]. Allow popups or open this app in a new tab.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Google Sign-In popup was closed before completing authentication [auth/popup-closed-by-user]. Please try again.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'A previous Google Sign-In popup request was cancelled [auth/cancelled-popup-request]. Please try again.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Google Sign-In provider is not enabled for this Firebase project [auth/operation-not-allowed]. Enable Google sign-in in Firebase Console.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while contacting Google/Firebase Auth [auth/network-request-failed]. Check your connection and try again.';
  }
  if (code === 'auth/internal-error') {
    return 'Firebase Auth encountered an internal error [auth/internal-error]. Try opening this app in a new tab or resetting sign-in.';
  }
  if (code === 'auth/timeout') {
    const detail = err instanceof Error ? err.message : 'Google Sign-In timed out.';
    return `${detail} [auth/timeout]`;
  }
  if (err instanceof Error) {
    return code ? `${err.message} [${code}]` : err.message;
  }
  return 'Unable to sign in with Google [auth/unknown].';
}

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);
export const logOut = () => signOut(auth);

export async function signInWithGoogleWithDiagnostics(
  timeoutMs: number = AUTH_TIMEOUT_MS,
  onStage?: (label: string) => void
): Promise<{ user: User; idToken: string }> {
  onStage?.('1. Opening Google Sign-In...');
  console.info('[AUTH] 1. Triggering Google Sign-In', {
    projectId: firebaseConfig.projectId,
    authDomain: firebaseConfig.authDomain,
    hostname: typeof window !== 'undefined' ? window.location.hostname : 'unknown',
    inIframe: typeof window !== 'undefined' ? window.self !== window.top : false,
    timeoutMs,
  });

  const credential = await withTimeout(
    signInWithPopup(auth, googleAuthProvider),
    timeoutMs,
    'auth/timeout',
    `Google Sign-In did not respond within ${Math.round(timeoutMs / 1000)}s. Your browser or the preview iframe may have blocked or severed the popup.`
  );

  const user = credential.user;
  console.info('[AUTH] 2. Firebase user returned', {
    uid: user.uid,
    email: user.email,
    emailVerified: user.emailVerified,
  });

  onStage?.('2. Retrieving ID token...');
  const idToken = await withTimeout(
    user.getIdToken(true),
    timeoutMs,
    'auth/timeout',
    `Timed out after ${Math.round(timeoutMs / 1000)}s while retrieving your Google ID token.`
  );

  console.info('[AUTH] 3. ID token obtained', {
    tokenLength: idToken.length,
  });

  return { user, idToken };
}

export async function getFreshIdToken(timeoutMs: number = AUTH_TIMEOUT_MS): Promise<string | null> {
  await withTimeout(
    auth.authStateReady(),
    timeoutMs,
    'auth/timeout',
    `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for Firebase Auth state.`
  );
  const user = auth.currentUser;
  if (!user) return null;
  return withTimeout(
    user.getIdToken(),
    timeoutMs,
    'auth/timeout',
    `Timed out after ${Math.round(timeoutMs / 1000)}s refreshing your Google ID token.`
  );
}
