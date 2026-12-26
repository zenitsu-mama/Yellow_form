import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ExternalLink, FileSpreadsheet, QrCode, RotateCcw, ShieldCheck } from 'lucide-react';
import {
  AUTH_TIMEOUT_MS,
  formatFirebaseAuthError,
  logOut,
  signInWithGoogleWithDiagnostics,
} from '../lib/firebase';
import { ApiError, apiRequest } from '../lib/api';
import type { SessionUser } from '../lib/types';

interface LoginViewProps {
  externalError?: string | null;
  onSignInStart?: () => void;
  onSignInEnd?: () => void;
  onSuccess: (user: SessionUser) => void;
  onOpenVerify: (batchCode: string) => void;
}

function formatSignInError(err: unknown): string {
  if (err instanceof ApiError) {
    const meta = [err.status ? `HTTP ${err.status}` : null, err.code ?? null]
      .filter(Boolean)
      .join(' · ');
    return meta ? `${err.message} (${meta})` : err.message;
  }
  return formatFirebaseAuthError(err);
}

export function LoginView({
  externalError,
  onSignInStart,
  onSignInEnd,
  onSuccess,
  onOpenVerify,
}: LoginViewProps) {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [stageLabel, setStageLabel] = useState<string>('Continue with Google');
  const attemptIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleReset = async () => {
    attemptIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setLoading(false);
    setStageLabel('Continue with Google');
    setError(null);
    onSignInEnd?.();
    console.info('[AUTH] Reset triggered: clearing any stale Firebase auth session');
    await logOut().catch(() => {});
  };

  const handleGoogleSignIn = async () => {
    const attemptId = ++attemptIdRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setError(null);
    setLoading(true);
    setStageLabel('1. Opening Google Sign-In...');
    onSignInStart?.();

    let verificationSucceeded = false;

    try {
      const { idToken } = await signInWithGoogleWithDiagnostics(AUTH_TIMEOUT_MS, (label) => {
        if (attemptIdRef.current === attemptId) {
          setStageLabel(label);
        }
      });

      if (attemptIdRef.current !== attemptId) {
        await logOut().catch(() => {});
        return;
      }

      setStageLabel('3. Verifying with server...');
      const res = await apiRequest<{ user: SessionUser }>('/api/auth/me', {
        bearerToken: idToken,
        timeoutMs: AUTH_TIMEOUT_MS,
        signal: controller.signal,
      });

      if (attemptIdRef.current !== attemptId) {
        return;
      }

      console.info('[AUTH] 4. Backend response status', {
        status: 200,
        email: res.user.email,
        role: res.user.role,
      });

      verificationSucceeded = true;
      onSuccess(res.user);
    } catch (err) {
      if (attemptIdRef.current !== attemptId) {
        return;
      }
      const message = formatSignInError(err);
      const status = err instanceof ApiError ? err.status : undefined;
      console.error('[AUTH] 5. Error/Timeout', {
        status,
        code: err instanceof Error && 'code' in err ? (err as { code?: unknown }).code : undefined,
        message,
      });
      await logOut().catch(() => {});
      setError(message);
    } finally {
      if (attemptIdRef.current === attemptId) {
        abortControllerRef.current = null;
        setLoading(false);
        setStageLabel('Continue with Google');
        if (!verificationSucceeded) {
          onSignInEnd?.();
        }
      }
    }
  };

  const displayError = error || externalError;
  const inIframe = typeof window !== 'undefined' && window.self !== window.top;
  const currentUrl = typeof window !== 'undefined' ? window.location.href : '/';

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-[#F7F8FA]">
      {/* Left Institutional Panel */}
      <div className="lg:col-span-6 bg-[#0B2545] text-white px-8 py-12 lg:px-14 lg:py-16 flex flex-col justify-between">
        <div>
          <div className="text-xs font-medium text-[#FEF08A] tracking-wide">
            Department of Commerce · Bangalore Central Campus
          </div>
          <h1 className="mt-4 text-3xl lg:text-4xl font-bold tracking-tight leading-tight text-balance">
            DoC Yellow Form &amp; Co-Curricular Claims Portal
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-slate-300 max-w-lg">
            Pre-KP approval, roster validation, and live QR verification for Department of Commerce student clubs. Built to turn 3–4 days of physical chasing into a single verified workflow.
          </p>

          <div className="mt-10 space-y-6 max-w-lg border-t border-white/15 pt-8">
            <div className="flex items-start gap-3.5">
              <ShieldCheck className="w-5 h-5 text-[#EAB308] shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-white">Identity-Bound Digital Approvals</div>
                <p className="text-sm text-slate-300 mt-0.5">
                  Zero uploaded signature images. Every sign-off is locked to a verified @christuniversity.in Google account and protected against tampering.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <QrCode className="w-5 h-5 text-[#EAB308] shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-white">Hybrid IPM Handoff &amp; Live Gate Pass</div>
                <p className="text-sm text-slate-300 mt-0.5">
                  Bind your 7-digit physical Yellow Form Application No. (e.g. 2604792) post-event and issue read-only QR verification links for class teachers.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <FileSpreadsheet className="w-5 h-5 text-[#EAB308] shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-white">Exact 13-Column KP Excel Export</div>
                <p className="text-sm text-slate-300 mt-0.5">
                  No direct KnowledgePro API dependency. Office staff download the locked, yellow-banner 13-column .xlsx workbook formatted for clean manual KP entry.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-12 pt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300">
          <span>CHRIST (Deemed to be University) · DoC Analytica</span>
          <button
            onClick={() => onOpenVerify('DOC-2026-0041')}
            className="text-[#FEF08A] hover:underline font-medium inline-flex items-center gap-1 whitespace-nowrap"
          >
            <span>Test Public QR Verify</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Right Sign-In Column */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-[440px] bg-white border border-slate-200 rounded-lg p-7 lg:p-8 space-y-4">
          <div className="border-b border-slate-100 pb-4">
            <h2 className="text-xl font-bold text-[#0B2545]">Staff &amp; Club Lead Sign-In</h2>
            <p className="text-sm text-slate-600 mt-1">
              For <span className="font-semibold text-[#0B2545]">Club Leads, Faculty Coordinators, Associate HoD &amp; DoC Office Staff</span> with an allowlisted <span className="font-mono text-[13px] text-[#0B2545]">@christuniversity.in</span> account.
            </p>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGoogleSignIn()}
            className="w-full h-11 px-4 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-70 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2.5"
          >
            <span>{loading ? stageLabel : 'Continue with Google'}</span>
          </button>

          {displayError && (
            <div
              role="alert"
              className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed break-words"
            >
              {displayError}
            </div>
          )}

          {(loading || displayError) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void handleReset()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B2545]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset / Try Again</span>
              </button>

              <a
                href={currentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B2545] hover:underline"
              >
                <span>Open in new tab</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}

          {!loading && !displayError && inIframe && (
            <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2">
              <span>Popup blocked inside preview?</span>
              <a
                href={currentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#0B2545] hover:underline"
              >
                <span>Open in new tab</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}

          <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200 rounded-md p-3">
            <span className="font-semibold text-[#0B2545]">Volunteer submitting event details?</span>{' '}
            Use the invite link shared by your Club Lead instead of logging in here.
          </p>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500">Class teacher scanning a pass?</span>
            <button
              onClick={() => onOpenVerify('DOC-2026-0041')}
              className="font-semibold text-[#0B2545] hover:underline"
            >
              Verify Batch QR →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
