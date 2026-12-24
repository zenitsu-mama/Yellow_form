import { useState } from 'react';
import { ArrowRight, FileSpreadsheet, QrCode, ShieldCheck } from 'lucide-react';
import { logOut, signInWithGoogle } from '../lib/firebase';
import { apiRequest } from '../lib/api';
import type { SessionUser } from '../lib/types';

interface LoginViewProps {
  externalError?: string | null;
  onSuccess: (user: SessionUser) => void;
  onOpenVerify: (batchCode: string) => void;
}

export function LoginView({ externalError, onSuccess, onOpenVerify }: LoginViewProps) {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInWithGoogle();
      const res = await apiRequest<{ user: SessionUser }>('/api/auth/me');
      onSuccess(res.user);
    } catch (err) {
      await logOut().catch(() => {});
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to sign in with Google.';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const displayError = error || externalError;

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
                  Zero uploaded signature images. Every sign-off is locked to a verified @christuniversity.in Google account with SHA-256 roster hashing.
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
        <div className="w-full max-w-[440px] bg-white border border-slate-200 rounded-lg p-7 lg:p-8 space-y-5">
          <div className="border-b border-slate-100 pb-4">
            <h2 className="text-xl font-bold text-[#0B2545]">Sign in with Google SSO</h2>
            <p className="text-sm text-slate-600 mt-1">
              Access is restricted strictly to <span className="font-mono text-[13px] text-[#0B2545]">@christuniversity.in</span> Google accounts.
            </p>
          </div>

          {displayError && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
              {displayError}
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGoogleSignIn()}
            className="w-full h-11 px-4 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-60 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2.5"
          >
            <span>{loading ? 'Verifying Google account...' : 'Continue with Google'}</span>
          </button>

          <p className="text-xs text-slate-500 leading-relaxed">
            Your role (Student Volunteer, Club Lead, Faculty Coordinator, Associate HoD, or DoC Office Admin) is resolved automatically from the department allowlist after Google identity verification.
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
