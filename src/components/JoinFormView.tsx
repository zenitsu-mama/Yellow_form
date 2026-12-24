import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { logOut, signInWithGoogle } from '../lib/firebase';
import type { SessionUser } from '../lib/types';
import {
  DOC_CLASS_CODES,
  EVENT_ROLES,
  MORNING_PERIODS,
  PERIOD_LABELS,
  REGULAR_PERIODS,
  formatDateDDMMYYYY,
} from '../lib/validation';

interface InviteInfo {
  batchId: string;
  batchCode: string;
  eventName: string;
  clubName: string;
  activityType: string;
  eventStartDate: string;
  eventEndDate: string;
  allowedDates: string[];
  inviteOpen: boolean;
  status: string;
  submittedCount: number;
}

interface JoinFormViewProps {
  token: string;
  user: SessionUser | null;
  onLoginSuccess: (u: SessionUser) => void;
  onBack: () => void;
}

export function JoinFormView({ token, user, onLoginSuccess, onBack }: JoinFormViewProps) {
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ saved: number; flaggedBelow75: boolean } | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [regNo, setRegNo] = useState('');
  const [studentName, setStudentName] = useState(user?.fullName ?? '');
  const [className, setClassName] = useState<string>('4BCOMAFA');
  const [roleInEvent, setRoleInEvent] = useState<string>('Volunteer');
  const [withoutPct, setWithoutPct] = useState('');
  const [withPct, setWithPct] = useState('');
  const [shiftMode, setShiftMode] = useState<'REGULAR' | 'MORNING'>('REGULAR');
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setLoading(true);
    apiRequest<InviteInfo>(`/api/join/${token}`)
      .then((res) => {
        setInfo(res);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Invalid link'))
      .finally(() => setLoading(false));
  }, [token]);

  useEffect(() => {
    if (user?.fullName && !studentName) setStudentName(user.fullName);
  }, [user, studentName]);

  const toggleDatePeriod = (date: string, period: string) => {
    setSelections((prev) => {
      const current = prev[date] ?? [];
      if (current.includes(period)) {
        return { ...prev, [date]: current.filter((p) => p !== period) };
      }
      if (current.length >= 6) return prev;
      return { ...prev, [date]: [...current, period] };
    });
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoggingIn(true);
    try {
      await signInWithGoogle();
      const res = await apiRequest<{ user: SessionUser }>('/api/auth/me');
      onLoginSuccess(res.user);
      setStudentName(res.user.fullName);
    } catch (err) {
      await logOut().catch(() => {});
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const dateSelections = Object.entries(selections)
      .filter(([, periods]) => periods.length > 0)
      .map(([claimDate, periods]) => ({ claimDate, periods }));

    if (dateSelections.length === 0) {
      setError('Select at least one period for one or more event dates.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ saved: number; flaggedBelow75: boolean }>(
        `/api/join/${token}`,
        {
          method: 'POST',
          body: JSON.stringify({
            regNo,
            studentName,
            className,
            roleInEvent,
            attendanceWithoutClaims: Number(withoutPct),
            attendanceWithClaims: Number(withPct),
            dateSelections,
          }),
        }
      );
      setDone(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit attendance.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] py-6 px-4">
      <div className="max-w-lg mx-auto space-y-4">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B2545] hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Portal</span>
        </button>

        {loading && (
          <div className="bg-white border border-slate-200 rounded-lg p-6 text-sm text-slate-500">
            Loading event self-entry form...
          </div>
        )}

        {!loading && !info && (
          <div className="bg-white border border-red-200 rounded-lg p-6 text-sm text-red-800">
            {error || 'This volunteer self-entry link is invalid.'}
          </div>
        )}

        {info && (
          <>
            <div className="bg-[#0B2545] text-white rounded-lg p-5">
              <div className="text-xs text-[#FEF08A] font-medium">
                {info.clubName} · {info.batchCode}
              </div>
              <h1 className="text-xl font-bold mt-1">{info.eventName}</h1>
              <p className="text-xs text-slate-300 mt-1">
                Volunteer Self-Entry · {formatDateDDMMYYYY(info.eventStartDate)} to{' '}
                {formatDateDDMMYYYY(info.eventEndDate)} · {info.submittedCount} submitted so far
              </p>
            </div>

            {!info.inviteOpen ? (
              <div className="bg-white border border-amber-200 rounded-lg p-6 text-sm text-amber-900">
                Self-entry is currently closed for this batch. Contact your Club Lead if you need to be added.
              </div>
            ) : !user ? (
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                <div className="text-sm font-bold text-[#0B2545]">
                  Sign in with your @christuniversity.in Google account
                </div>
                {error && (
                  <div className="p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-800">
                    {error}
                  </div>
                )}
                <button
                  type="button"
                  disabled={loggingIn}
                  onClick={() => void handleGoogleSignIn()}
                  className="w-full h-11 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-60 text-white text-sm font-semibold"
                >
                  {loggingIn ? 'Verifying...' : 'Continue with Google'}
                </button>
              </div>
            ) : done ? (
              <div className="bg-white border border-emerald-200 rounded-lg p-6 text-center space-y-3">
                <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                <h2 className="text-lg font-bold text-[#0B2545]">Submission Recorded</h2>
                <p className="text-sm text-slate-600">
                  Saved {done.saved} day(s) for <span className="font-mono font-semibold">{regNo}</span> under {user.email}.
                  {done.flaggedBelow75 &&
                    ' Your physical attendance is below 75%, so it has been soft-flagged for Faculty and Associate HoD review.'}
                </p>
                <button
                  onClick={() => setDone(null)}
                  className="mt-2 px-4 py-2 rounded-md border border-slate-300 text-xs font-semibold text-[#0B2545]"
                >
                  Edit My Submission
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleSubmit}
                className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
              >
                <div className="text-xs text-slate-600 pb-2 border-b border-slate-100">
                  Locked to <span className="font-mono font-semibold text-[#0B2545]">{user.email}</span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    1. Register Number (7 digits)
                  </label>
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    maxLength={7}
                    value={regNo}
                    onChange={(e) => setRegNo(e.target.value.replace(/\D/g, ''))}
                    placeholder="e.g. 2411205"
                    className="w-full h-11 px-3 border border-slate-300 rounded-md font-mono text-base tracking-wider"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    2. Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    className="w-full h-11 px-3 border border-slate-300 rounded-md text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      3. Class Name
                    </label>
                    <select
                      value={className}
                      onChange={(e) => setClassName(e.target.value)}
                      className="w-full h-11 px-3 border border-slate-300 rounded-md text-sm bg-white"
                    >
                      {DOC_CLASS_CODES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Event Role
                    </label>
                    <select
                      value={roleInEvent}
                      onChange={(e) => setRoleInEvent(e.target.value)}
                      className="w-full h-11 px-3 border border-slate-300 rounded-md text-sm bg-white"
                    >
                      {EVENT_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      4a. Att. % (Without Claims)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      required
                      value={withoutPct}
                      onChange={(e) => setWithoutPct(e.target.value)}
                      placeholder="e.g. 81.50"
                      className="w-full h-11 px-3 border border-slate-300 rounded-md font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      4b. Att. % (With Claims)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      required
                      value={withPct}
                      onChange={(e) => setWithPct(e.target.value)}
                      placeholder="e.g. 84.20"
                      className="w-full h-11 px-3 border border-slate-300 rounded-md font-mono text-sm"
                    />
                  </div>
                </div>

                {withoutPct !== '' && Number(withoutPct) < 75 && (
                  <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    Note: Below 75% physical attendance will be flagged for Faculty Coordinator and Associate HoD review. You can still submit this form.
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-semibold text-slate-700">
                      5. Missed Dates &amp; Periods
                    </label>
                    <div className="flex p-0.5 bg-slate-100 rounded text-[11px]">
                      <button
                        type="button"
                        onClick={() => setShiftMode('MORNING')}
                        className={`px-2 py-1 rounded font-semibold ${
                          shiftMode === 'MORNING' ? 'bg-white text-[#0B2545]' : 'text-slate-600'
                        }`}
                      >
                        7:00 AM
                      </button>
                      <button
                        type="button"
                        onClick={() => setShiftMode('REGULAR')}
                        className={`px-2 py-1 rounded font-semibold ${
                          shiftMode === 'REGULAR' ? 'bg-white text-[#0B2545]' : 'text-slate-600'
                        }`}
                      >
                        9:45 AM
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {info.allowedDates.map((d) => {
                      const chosen = selections[d] ?? [];
                      return (
                        <div key={d} className="p-3 border border-slate-200 rounded-md bg-slate-50/50">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-mono font-semibold text-[#0B2545]">
                              {formatDateDDMMYYYY(d)}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {chosen.length} / 6 periods
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {(shiftMode === 'MORNING' ? MORNING_PERIODS : REGULAR_PERIODS).map((p) => {
                              const active = chosen.includes(p);
                              return (
                                <button
                                  key={p}
                                  type="button"
                                  onClick={() => toggleDatePeriod(d, p)}
                                  className={`px-2.5 py-2 rounded border text-xs font-mono transition-colors ${
                                    active
                                      ? 'bg-[#0B2545] border-[#0B2545] text-white'
                                      : 'bg-white border-slate-300 text-slate-700'
                                  }`}
                                >
                                  {PERIOD_LABELS[p]}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {error && (
                  <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-60 text-white text-sm font-semibold"
                >
                  {submitting ? 'Submitting...' : 'Submit My Attendance'}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
