import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  CopyCheck,
  ExternalLink,
  Plus,
  RotateCcw,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api';
import {
  AUTH_TIMEOUT_MS,
  formatFirebaseAuthError,
  logOut,
  signInWithGoogleWithDiagnostics,
} from '../lib/firebase';
import type { ClaimEntry, SessionUser } from '../lib/types';
import {
  CHRIST_EMAIL_REGEX,
  DOC_CLASS_CODES,
  EVENT_ROLES,
  MORNING_PERIODS,
  PERIOD_LABELS,
  REG_NO_REGEX,
  REGULAR_PERIODS,
  formatDateDDMMYYYY,
} from '../lib/validation';

const MAX_MEMBER_ROWS = 100;

interface InviteInfo {
  batchId: string;
  batchCode: string;
  eventName: string;
  clubName: string;
  activityType: string;
  eventStartDate: string;
  eventEndDate: string;
  allowedDates: string[];
  daySheets?: {
    claimDate: string;
    sheetCode: string;
    ipmApplicationNo: string | null;
  }[];
  inviteOpen: boolean;
  status: string;
  submittedCount: number;
  existingKeys: string[];
}

interface MemberDraftRow {
  uid: string;
  regNo: string;
  studentName: string;
  studentEmail: string;
  className: string;
  roleInEvent: string;
  attendanceWithoutClaims: string;
  attendanceWithClaims: string;
  shiftMode: 'REGULAR' | 'MORNING';
  selections: Record<string, string[]>;
  expanded: boolean;
}

interface ServerConflict {
  rowIndex: number;
  regNo: string;
  claimDate: string;
  reason: string;
}

interface SubmissionReceipt {
  saved: number;
  memberCount: number;
  flaggedBelow75Count: number;
  submittedByEmail: string;
  entries: ClaimEntry[];
}

interface JoinFormViewProps {
  token: string;
  user: SessionUser | null;
  onSignInStart?: () => void;
  onSignInEnd?: () => void;
  onLoginSuccess: (u: SessionUser) => void;
  onBack: () => void;
}

let uidCounter = 1;
function createBlankRow(overrides?: Partial<MemberDraftRow>): MemberDraftRow {
  uidCounter += 1;
  return {
    uid: `row-${uidCounter}`,
    regNo: '',
    studentName: '',
    studentEmail: '',
    className: '4BCOMAFA',
    roleInEvent: 'Volunteer',
    attendanceWithoutClaims: '',
    attendanceWithClaims: '',
    shiftMode: 'REGULAR',
    selections: {},
    expanded: true,
    ...overrides,
  };
}

function cloneSelections(selections: Record<string, string[]>): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const [date, periods] of Object.entries(selections)) {
    if (periods.length > 0) {
      next[date] = [...periods];
    }
  }
  return next;
}

export function JoinFormView({
  token,
  user,
  onSignInStart,
  onSignInEnd,
  onLoginSuccess,
  onBack,
}: JoinFormViewProps) {
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginStage, setLoginStage] = useState('Continue with Google');
  const attemptIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [rows, setRows] = useState<MemberDraftRow[]>(() => [createBlankRow()]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [serverRowErrors, setServerRowErrors] = useState<Record<number, string[]>>({});
  const [receipt, setReceipt] = useState<SubmissionReceipt | null>(null);
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);

  const fetchInviteInfo = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<InviteInfo>(`/api/join/${token}`);
      setInfo(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid invite link.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void fetchInviteInfo();
  }, [fetchInviteInfo]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const flashNotice = (msg: string) => {
    setCopiedNotice(msg);
    setTimeout(() => setCopiedNotice((cur) => (cur === msg ? null : cur)), 2500);
  };

  const handleResetSignIn = async () => {
    attemptIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setLoggingIn(false);
    setLoginStage('Continue with Google');
    setError(null);
    onSignInEnd?.();
    await logOut().catch(() => {});
  };

  const handleGoogleSignIn = async () => {
    const attemptId = ++attemptIdRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setError(null);
    setLoggingIn(true);
    setLoginStage('1. Opening Google Sign-In...');
    onSignInStart?.();

    let verificationSucceeded = false;

    try {
      const { idToken } = await signInWithGoogleWithDiagnostics(AUTH_TIMEOUT_MS, (label) => {
        if (attemptIdRef.current === attemptId) setLoginStage(label);
      });

      if (attemptIdRef.current !== attemptId) {
        await logOut().catch(() => {});
        return;
      }

      setLoginStage('3. Verifying @christuniversity.in identity...');
      const res = await apiRequest<{ user: SessionUser }>('/api/auth/christ-identity', {
        bearerToken: idToken,
        timeoutMs: AUTH_TIMEOUT_MS,
        signal: controller.signal,
      });

      if (attemptIdRef.current !== attemptId) return;

      verificationSucceeded = true;
      onLoginSuccess(res.user);
    } catch (err) {
      if (attemptIdRef.current !== attemptId) return;
      const message =
        err instanceof ApiError
          ? `${err.message} (${[err.status ? `HTTP ${err.status}` : null, err.code ?? null].filter(Boolean).join(' · ')})`
          : formatFirebaseAuthError(err);
      await logOut().catch(() => {});
      setError(message);
    } finally {
      if (attemptIdRef.current === attemptId) {
        abortControllerRef.current = null;
        setLoggingIn(false);
        setLoginStage('Continue with Google');
        if (!verificationSucceeded) onSignInEnd?.();
      }
    }
  };

  const updateRow = (uid: string, patch: Partial<MemberDraftRow>) => {
    setRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));
    setServerRowErrors({});
    setSubmitError(null);
  };

  const toggleDatePeriod = (uid: string, date: string, period: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.uid !== uid) return r;
        const current = r.selections[date] ?? [];
        if (current.includes(period)) {
          const nextPeriods = current.filter((p) => p !== period);
          const nextSelections = { ...r.selections };
          if (nextPeriods.length === 0) {
            delete nextSelections[date];
          } else {
            nextSelections[date] = nextPeriods;
          }
          return { ...r, selections: nextSelections };
        }
        if (current.length >= 6) return r;
        return {
          ...r,
          selections: { ...r.selections, [date]: [...current, period] },
        };
      })
    );
    setServerRowErrors({});
    setSubmitError(null);
  };

  const handleUseMyDetails = () => {
    if (!user) return;
    setRows((prev) => {
      if (prev.length === 0) return prev;
      return prev.map((row, idx) =>
        idx === 0
          ? {
              ...row,
              studentName: user.fullName,
              studentEmail: CHRIST_EMAIL_REGEX.test(user.email) ? user.email : '',
              expanded: true,
            }
          : row
      );
    });
    flashNotice('Filled Row 1 with your name and @christuniversity.in email.');
  };

  const handleAddRows = (count: number) => {
    setRows((prev) => {
      const remaining = MAX_MEMBER_ROWS - prev.length;
      if (remaining <= 0) return prev;
      const toAdd = Math.min(count, remaining);
      const next = Array.from({ length: toAdd }, () => createBlankRow({ expanded: toAdd === 1 }));
      return [...prev, ...next];
    });
  };

  const handleDuplicateRow = (index: number) => {
    setRows((prev) => {
      if (prev.length >= MAX_MEMBER_ROWS) return prev;
      const source = prev[index];
      const copy = createBlankRow({
        className: source.className,
        roleInEvent: source.roleInEvent,
        shiftMode: source.shiftMode,
        selections: cloneSelections(source.selections),
        expanded: true,
      });
      const next = [...prev];
      next.splice(index + 1, 0, copy);
      return next;
    });
    flashNotice(`Duplicated Row ${index + 1} schedule (Class, Role, Dates, Shift & Periods).`);
  };

  const handleApplyRow1ToAll = () => {
    setRows((prev) => {
      if (prev.length <= 1) return prev;
      const first = prev[0];
      return prev.map((row, idx) =>
        idx === 0
          ? row
          : {
              ...row,
              shiftMode: first.shiftMode,
              selections: cloneSelections(first.selections),
            }
      );
    });
    flashNotice('Applied Row 1 dates, shift, and periods to all rows.');
  };

  const handleRemoveRow = (uid: string) => {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.uid !== uid)));
    setServerRowErrors({});
    setSubmitError(null);
  };

  const existingKeySet = useMemo(
    () => new Set(info?.existingKeys ?? []),
    [info?.existingKeys]
  );

  const daySheetByDate = useMemo(() => {
    const map = new Map<string, { sheetCode: string; ipmApplicationNo: string | null }>();
    for (const ds of info?.daySheets ?? []) {
      map.set(ds.claimDate, {
        sheetCode: ds.sheetCode,
        ipmApplicationNo: ds.ipmApplicationNo,
      });
    }
    return map;
  }, [info?.daySheets]);

  // Live validation across all rows + duplicate detection (both in-form and in-batch)
  const validation = useMemo(() => {
    const errorsByRow: string[][] = rows.map(() => []);
    const seenPairs = new Map<string, number>();
    let totalStudentDays = 0;
    let flaggedBelow75Rows = 0;

    rows.forEach((row, idx) => {
      const regNo = row.regNo.trim();
      const name = row.studentName.trim();
      const email = row.studentEmail.trim().toLowerCase();
      const withoutStr = row.attendanceWithoutClaims.trim();
      const withStr = row.attendanceWithClaims.trim();
      const withoutVal = Number(withoutStr);
      const withVal = Number(withStr);
      const dateEntries = Object.entries(row.selections).filter(([, p]) => p.length > 0);

      if (!REG_NO_REGEX.test(regNo)) {
        errorsByRow[idx].push('Reg No must be exactly 7 digits.');
      }
      if (name.length < 2) {
        errorsByRow[idx].push('Enter student full name.');
      }
      if (email && !CHRIST_EMAIL_REGEX.test(email)) {
        errorsByRow[idx].push('Teammate email must end with @christuniversity.in.');
      }
      if (withoutStr === '' || Number.isNaN(withoutVal) || withoutVal < 0 || withoutVal > 100) {
        errorsByRow[idx].push('Enter Att. % (without claims) between 0 and 100.');
      } else if (withoutVal < 75) {
        flaggedBelow75Rows += Math.max(1, dateEntries.length);
      }
      if (withStr === '' || Number.isNaN(withVal) || withVal < 0 || withVal > 100) {
        errorsByRow[idx].push('Enter Att. % (with claims) between 0 and 100.');
      } else if (!Number.isNaN(withoutVal) && withVal < withoutVal) {
        errorsByRow[idx].push('Att. % with claims must be ≥ without claims.');
      }
      if (dateEntries.length === 0) {
        errorsByRow[idx].push('Select at least 1 date and period.');
      }

      for (const [date, periods] of dateEntries) {
        totalStudentDays += 1;
        if (periods.length > 6) {
          errorsByRow[idx].push(`Max 6 periods allowed on ${formatDateDDMMYYYY(date)}.`);
        }
        if (REG_NO_REGEX.test(regNo)) {
          const key = `${regNo}|${date}`;
          if (seenPairs.has(key)) {
            const firstIdx = seenPairs.get(key)!;
            errorsByRow[idx].push(
              `Duplicate (${regNo}, ${formatDateDDMMYYYY(date)}) — already in Row ${firstIdx + 1}.`
            );
          } else {
            seenPairs.set(key, idx);
          }
          if (existingKeySet.has(key)) {
            errorsByRow[idx].push(
              `Already submitted: ${regNo} on ${formatDateDDMMYYYY(date)} is already in this batch.`
            );
          }
        }
      }

      const srvErrs = serverRowErrors[idx];
      if (srvErrs && srvErrs.length > 0) {
        for (const msg of srvErrs) {
          if (!errorsByRow[idx].includes(msg)) {
            errorsByRow[idx].push(msg);
          }
        }
      }
    });

    const totalErrors = errorsByRow.reduce((sum, list) => sum + list.length, 0);
    return {
      errorsByRow,
      totalErrors,
      memberCount: rows.length,
      totalStudentDays,
      flaggedBelow75Rows,
    };
  }, [rows, existingKeySet, serverRowErrors]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setServerRowErrors({});

    if (validation.totalErrors > 0) {
      setSubmitError(
        `Fix ${validation.totalErrors} validation issue(s) highlighted in the rows below before submitting.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        entries: rows.map((r) => ({
          regNo: r.regNo.trim(),
          studentName: r.studentName.trim(),
          studentEmail: r.studentEmail.trim().toLowerCase() || null,
          className: r.className,
          roleInEvent: r.roleInEvent,
          attendanceWithoutClaims: Number(r.attendanceWithoutClaims),
          attendanceWithClaims: Number(r.attendanceWithClaims),
          dateSelections: Object.entries(r.selections)
            .filter(([, periods]) => periods.length > 0)
            .map(([claimDate, periods]) => ({ claimDate, periods })),
        })),
      };

      const res = await apiRequest<SubmissionReceipt>(`/api/join/${token}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setReceipt(res);
      setInfo((prev) =>
        prev
          ? {
              ...prev,
              submittedCount:
                prev.submittedCount +
                new Set(
                  res.entries
                    .map((en) => en.regNo)
                    .filter((reg) => !prev.existingKeys.some((k) => k.startsWith(`${reg}|`)))
                ).size,
              existingKeys: [
                ...prev.existingKeys,
                ...res.entries.map((en) => `${en.regNo}|${en.claimDate}`),
              ],
            }
          : prev
      );
    } catch (err) {
      if (err instanceof ApiError) {
        const conflicts = Array.isArray(err.payload?.conflicts)
          ? (err.payload.conflicts as ServerConflict[])
          : [];
        if (conflicts.length > 0) {
          const map: Record<number, string[]> = {};
          for (const c of conflicts) {
            if (!map[c.rowIndex]) map[c.rowIndex] = [];
            map[c.rowIndex].push(c.reason);
          }
          setServerRowErrors(map);
          setRows((prev) =>
            prev.map((row, idx) => (map[idx] ? { ...row, expanded: true } : row))
          );
        }
        setSubmitError(err.message);
      } else {
        setSubmitError(err instanceof Error ? err.message : 'Could not submit team details.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitMore = () => {
    setReceipt(null);
    setRows([createBlankRow()]);
    setServerRowErrors({});
    setSubmitError(null);
    void fetchInviteInfo();
  };

  const isChristUser = Boolean(user && CHRIST_EMAIL_REGEX.test(user.email));
  const row1HasDates = Object.values(rows[0]?.selections ?? {}).some((p) => p.length > 0);

  return (
    <div className="min-h-screen bg-[#F7F8FA] pb-28">
      <div className="max-w-[1320px] mx-auto px-4 lg:px-8 py-6 space-y-5">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B2545] hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Portal</span>
        </button>

        {loading && (
          <div className="bg-white border border-slate-200 rounded-lg p-6 text-sm text-slate-500">
            Loading team roster invite form...
          </div>
        )}

        {!loading && !info && (
          <div className="bg-white border border-red-200 rounded-lg p-6 text-sm text-red-800">
            {error || 'This volunteer invite link is invalid or has expired.'}
          </div>
        )}

        {info && (
          <>
            {/* Header Banner */}
            <div className="bg-[#0B2545] text-white rounded-lg p-5 lg:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="text-xs text-[#FEF08A] font-medium">
                  {info.clubName} · {info.batchCode}
                </div>
                <h1 className="text-xl lg:text-2xl font-bold mt-1">{info.eventName}</h1>
                <p className="text-xs text-slate-300 mt-1">
                  Team Roster Entry · {formatDateDDMMYYYY(info.eventStartDate)} to{' '}
                  {formatDateDDMMYYYY(info.eventEndDate)} · {info.submittedCount} member(s) already submitted
                </p>
                {info.daySheets && info.daySheets.some((ds) => ds.ipmApplicationNo) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {info.daySheets.map((ds) => (
                      <span
                        key={ds.claimDate}
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-white/10 border border-white/20 text-[11px] font-mono text-white"
                      >
                        <span className="text-slate-300">{formatDateDDMMYYYY(ds.claimDate)}:</span>
                        <span className="font-semibold text-[#FEF08A]">
                          {ds.ipmApplicationNo ?? 'Unassigned'}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {user && isChristUser && (
                <div className="bg-white/10 border border-white/15 rounded-md px-3.5 py-2 text-xs">
                  <div className="text-slate-300">Submitting as (accountable Christ account)</div>
                  <div className="font-mono font-semibold text-[#FEF08A] mt-0.5">{user.email}</div>
                </div>
              )}
            </div>

            {!info.inviteOpen ? (
              <div className="bg-white border border-amber-200 rounded-lg p-6 text-sm text-amber-900">
                Team submissions are currently closed for this batch ({info.status}). Contact your Club Lead if additional teammates need to be added.
              </div>
            ) : !user ? (
              <div className="max-w-md bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                <div>
                  <h2 className="text-base font-bold text-[#0B2545]">
                    Sign in with @christuniversity.in
                  </h2>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Any verified <span className="font-mono">@christuniversity.in</span> student can enter one or multiple teammates in a single submission. Your email is logged for accountability.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loggingIn}
                  onClick={() => void handleGoogleSignIn()}
                  className="w-full h-11 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-70 text-white text-sm font-semibold"
                >
                  {loggingIn ? loginStage : 'Continue with Google'}
                </button>
                {error && (
                  <div
                    role="alert"
                    className="p-3 rounded bg-red-50 border border-red-200 text-xs text-red-800 break-words"
                  >
                    {error}
                  </div>
                )}
                {(loggingIn || error) && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void handleResetSignIn()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B2545]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset / Try Again</span>
                    </button>
                    <a
                      href={typeof window !== 'undefined' ? window.location.href : '/'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B2545] hover:underline"
                    >
                      <span>Open in new tab</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                )}
              </div>
            ) : !isChristUser ? (
              <div
                role="alert"
                className="bg-red-50 border border-red-200 rounded-lg p-5 text-sm text-red-800"
              >
                Access restricted: only verified <span className="font-mono">@christuniversity.in</span> accounts can submit team rosters. Current account: <span className="font-mono font-semibold">{user.email}</span> (DOMAIN_RESTRICTED).
              </div>
            ) : receipt ? (
              <div className="bg-white border border-emerald-200 rounded-lg p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <h2 className="text-lg font-bold text-[#0B2545]">
                        Team Details Recorded ({receipt.saved} row{receipt.saved === 1 ? '' : 's'})
                      </h2>
                      <p className="text-xs text-slate-600 mt-1">
                        Saved <span className="font-semibold">{receipt.memberCount}</span> member(s) ·{' '}
                        <span className="font-semibold">{receipt.saved}</span> student-day row(s) · Entered by{' '}
                        <span className="font-mono font-semibold text-[#0B2545]">
                          {receipt.submittedByEmail}
                        </span>
                        {receipt.flaggedBelow75Count > 0 && (
                          <span className="text-amber-800 font-medium">
                            {' '}· {receipt.flaggedBelow75Count} row(s) soft-flagged &lt;75% for review.
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleSubmitMore}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-md bg-[#0B2545] hover:bg-[#133660] text-white text-xs font-semibold whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Submit More Members</span>
                  </button>
                </div>

                <div className="space-y-4">
                  {Array.from(
                    receipt.entries.reduce((map, entry) => {
                      const list = map.get(entry.claimDate) ?? [];
                      list.push(entry);
                      map.set(entry.claimDate, list);
                      return map;
                    }, new Map<string, ClaimEntry[]>())
                  )
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([dateKey, dateEntries]) => (
                      <div key={dateKey} className="overflow-x-auto border border-slate-200 rounded-md">
                        <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between text-xs">
                          <span className="font-bold text-[#0B2545]">
                            Daily Claim Sheet:{' '}
                            <span className="font-mono">{formatDateDDMMYYYY(dateKey)}</span>
                          </span>
                          <span className="text-[11px] font-medium text-slate-600">
                            {dateEntries.length} row{dateEntries.length === 1 ? '' : 's'}
                          </span>
                        </div>
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                              <th className="py-2 px-3">Reg No</th>
                              <th className="py-2 px-3">Student &amp; Class</th>
                              <th className="py-2 px-3">Date</th>
                              <th className="py-2 px-3">Periods</th>
                              <th className="py-2 px-3 text-right whitespace-nowrap">
                                Without Claims (%)
                              </th>
                              <th className="py-2 px-3 text-right whitespace-nowrap">
                                With Claims (%)
                              </th>
                              <th className="py-2 px-3">Entered By</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {dateEntries.map((en) => (
                              <tr key={en.id}>
                                <td className="py-2 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                                  {en.regNo}
                                </td>
                                <td className="py-2 px-3">
                                  <div className="font-semibold text-slate-900">{en.studentName}</div>
                                  <div className="text-[11px] text-slate-500">
                                    {en.className} · {en.roleInEvent}
                                    {en.studentEmail && ` · ${en.studentEmail}`}
                                  </div>
                                </td>
                                <td className="py-2 px-3 font-mono whitespace-nowrap">
                                  {formatDateDDMMYYYY(en.claimDate)}
                                </td>
                                <td className="py-2 px-3 font-mono text-[11px]">
                                  {en.periods.map((p) => PERIOD_LABELS[p] ?? p).join(', ')}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                  <div className="inline-flex items-center justify-end gap-1.5">
                                    <span
                                      className={
                                        en.isBelow75Flag
                                          ? 'font-bold text-red-700'
                                          : 'text-slate-900'
                                      }
                                    >
                                      {en.attendanceWithoutClaims.toFixed(1)}%
                                    </span>
                                    {en.isBelow75Flag && (
                                      <span className="inline-block px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold">
                                        &lt;75%
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-800">
                                  {en.attendanceWithClaims.toFixed(1)}%
                                </td>
                                <td className="py-2 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                                  {en.submittedByEmail}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ))}
                </div>
              </div>
            ) : (
              <form id="team-join-form" onSubmit={handleSubmit} className="space-y-4">
                {/* Speed Toolbar */}
                <div className="bg-white border border-slate-200 rounded-lg p-3.5 lg:p-4 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleUseMyDetails}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#0B2545]/25 bg-[#0B2545]/5 hover:bg-[#0B2545]/10 text-xs font-semibold text-[#0B2545]"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Use my details for Row 1</span>
                    </button>
                    <button
                      type="button"
                      disabled={rows.length >= MAX_MEMBER_ROWS}
                      onClick={() => handleAddRows(1)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-50 text-xs font-semibold text-white"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+ Add Row</span>
                    </button>
                    <button
                      type="button"
                      disabled={rows.length >= MAX_MEMBER_ROWS}
                      onClick={() => handleAddRows(5)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-[#0B2545]"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>+ Add 5 Rows</span>
                    </button>
                    <button
                      type="button"
                      disabled={rows.length <= 1 || !row1HasDates}
                      onClick={handleApplyRow1ToAll}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-slate-700"
                    >
                      <CopyCheck className="w-3.5 h-3.5" />
                      <span>Apply Row 1 Dates, Shift &amp; Periods to All Rows</span>
                    </button>
                  </div>

                  <span className="text-[11px] font-mono text-slate-500">
                    {rows.length} / {MAX_MEMBER_ROWS} member rows
                  </span>
                </div>

                <div className="px-3.5 py-2 rounded-md bg-[#EEF3F9] border border-[#0B2545]/15 text-xs text-[#0B2545] font-medium">
                  Entries for different dates are automatically split into separate daily claim sheets upon submission.
                </div>

                {copiedNotice && (
                  <div className="px-3 py-2 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
                    {copiedNotice}
                  </div>
                )}

                {submitError && (
                  <div
                    role="alert"
                    className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed"
                  >
                    {submitError}
                  </div>
                )}

                {/* Member Rows — spreadsheet style on desktop, collapsible compact cards on mobile */}
                <div className="space-y-3">
                  {rows.map((row, idx) => {
                    const rowErrors = validation.errorsByRow[idx] ?? [];
                    const hasError = rowErrors.length > 0;
                    const below75 =
                      row.attendanceWithoutClaims !== '' &&
                      !Number.isNaN(Number(row.attendanceWithoutClaims)) &&
                      Number(row.attendanceWithoutClaims) < 75;
                    const selectedDayCount = Object.values(row.selections).filter(
                      (p) => p.length > 0
                    ).length;

                    return (
                      <div
                        key={row.uid}
                        className={`bg-white border rounded-lg overflow-hidden transition-colors ${
                          hasError
                            ? 'border-red-300'
                            : below75
                            ? 'border-amber-300'
                            : 'border-slate-200'
                        }`}
                      >
                        {/* Row Header Strip */}
                        <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-xs font-bold text-[#0B2545]">
                              Row {idx + 1}
                            </span>
                            {row.regNo && (
                              <span className="font-mono text-xs text-slate-600">
                                {row.regNo}
                              </span>
                            )}
                            {row.studentName && (
                              <span className="text-xs text-slate-700 truncate max-w-[180px]">
                                {row.studentName}
                              </span>
                            )}
                            {below75 && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-[10px] font-semibold text-amber-900">
                                <AlertTriangle className="w-3 h-3" />
                                <span>&lt;75% Flag</span>
                              </span>
                            )}
                            {hasError && (
                              <span className="px-1.5 py-0.5 rounded bg-red-100 text-[10px] font-semibold text-red-800">
                                {rowErrors.length} issue{rowErrors.length === 1 ? '' : 's'}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[11px] font-mono text-slate-500 mr-1 hidden sm:inline">
                              {selectedDayCount} day{selectedDayCount === 1 ? '' : 's'}
                            </span>
                            <button
                              type="button"
                              disabled={rows.length >= MAX_MEMBER_ROWS}
                              onClick={() => handleDuplicateRow(idx)}
                              title="Duplicate row schedule into a new row"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-[11px] font-semibold text-slate-700"
                            >
                              <Copy className="w-3 h-3" />
                              <span>Duplicate</span>
                            </button>
                            <button
                              type="button"
                              disabled={rows.length <= 1}
                              onClick={() => handleRemoveRow(row.uid)}
                              title="Remove row"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-200 bg-white hover:bg-red-50 disabled:opacity-40 text-[11px] font-semibold text-red-700"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span className="hidden sm:inline">Remove</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => updateRow(row.uid, { expanded: !row.expanded })}
                              aria-label={row.expanded ? 'Collapse row' : 'Expand row'}
                              className="lg:hidden p-1 rounded border border-slate-300 bg-white text-slate-600"
                            >
                              {row.expanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Row Body — always expanded on desktop, collapsible on mobile */}
                        <div className={`${row.expanded ? 'block' : 'hidden'} lg:block p-3.5 space-y-3`}>
                          {/* Core Fields Grid */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                            <div className="lg:col-span-2">
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Reg No (7 digits) *
                              </label>
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={7}
                                required
                                value={row.regNo}
                                onChange={(e) =>
                                  updateRow(row.uid, {
                                    regNo: e.target.value.replace(/\D/g, ''),
                                  })
                                }
                                placeholder="2411205"
                                className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-xs tracking-wide"
                              />
                            </div>

                            <div className="lg:col-span-2">
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Student Name *
                              </label>
                              <input
                                type="text"
                                required
                                value={row.studentName}
                                onChange={(e) =>
                                  updateRow(row.uid, { studentName: e.target.value })
                                }
                                placeholder="Full name"
                                className="w-full h-9 px-2.5 border border-slate-300 rounded-md text-xs"
                              />
                            </div>

                            <div className="lg:col-span-2">
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Class Name *
                              </label>
                              <select
                                value={row.className}
                                onChange={(e) =>
                                  updateRow(row.uid, { className: e.target.value })
                                }
                                className="w-full h-9 px-2 border border-slate-300 rounded-md text-xs bg-white"
                              >
                                {DOC_CLASS_CODES.map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="lg:col-span-2">
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Teammate Email (opt.)
                              </label>
                              <input
                                type="email"
                                value={row.studentEmail}
                                onChange={(e) =>
                                  updateRow(row.uid, { studentEmail: e.target.value })
                                }
                                placeholder="name@christuniversity.in"
                                className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-[11px]"
                              />
                            </div>

                            <div className="lg:col-span-2">
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Event Role
                              </label>
                              <select
                                value={row.roleInEvent}
                                onChange={(e) =>
                                  updateRow(row.uid, { roleInEvent: e.target.value })
                                }
                                className="w-full h-9 px-2 border border-slate-300 rounded-md text-xs bg-white"
                              >
                                {EVENT_ROLES.map((r) => (
                                  <option key={r} value={r}>
                                    {r}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="grid grid-cols-2 gap-2 lg:col-span-2">
                              <div>
                                <label
                                  title="Without Claims (%)"
                                  className="block text-[10px] font-semibold text-slate-700 mb-1 leading-tight whitespace-nowrap"
                                >
                                  Without Claims (%) *
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  max="100"
                                  required
                                  value={row.attendanceWithoutClaims}
                                  onChange={(e) =>
                                    updateRow(row.uid, {
                                      attendanceWithoutClaims: e.target.value,
                                    })
                                  }
                                  placeholder="81.5"
                                  className={`w-full h-9 px-2 border rounded-md font-mono text-xs ${
                                    below75 ? 'border-amber-400 bg-amber-50' : 'border-slate-300'
                                  }`}
                                />
                              </div>
                              <div>
                                <label
                                  title="With Claims (%)"
                                  className="block text-[10px] font-semibold text-slate-700 mb-1 leading-tight whitespace-nowrap"
                                >
                                  With Claims (%) *
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  max="100"
                                  required
                                  value={row.attendanceWithClaims}
                                  onChange={(e) =>
                                    updateRow(row.uid, {
                                      attendanceWithClaims: e.target.value,
                                    })
                                  }
                                  placeholder="84.2"
                                  className="w-full h-9 px-2 border border-slate-300 rounded-md font-mono text-xs"
                                />
                              </div>
                            </div>
                          </div>

                          {/* Dates, Shift & Periods Matrix */}
                          <div className="pt-2 border-t border-slate-100 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-slate-700">
                                Dates &amp; Missed Periods (max 6 per date) *
                              </span>
                              <div className="inline-flex p-0.5 bg-slate-100 rounded text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => updateRow(row.uid, { shiftMode: 'MORNING' })}
                                  className={`px-2 py-0.5 rounded font-semibold ${
                                    row.shiftMode === 'MORNING'
                                      ? 'bg-white text-[#0B2545]'
                                      : 'text-slate-600'
                                  }`}
                                >
                                  7:00 AM Shift
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateRow(row.uid, { shiftMode: 'REGULAR' })}
                                  className={`px-2 py-0.5 rounded font-semibold ${
                                    row.shiftMode === 'REGULAR'
                                      ? 'bg-white text-[#0B2545]'
                                      : 'text-slate-600'
                                  }`}
                                >
                                  9:45 AM Shift
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                              {info.allowedDates.map((d) => {
                                const chosen = row.selections[d] ?? [];
                                const isDupExisting =
                                  REG_NO_REGEX.test(row.regNo.trim()) &&
                                  chosen.length > 0 &&
                                  existingKeySet.has(`${row.regNo.trim()}|${d}`);
                                return (
                                  <div
                                    key={d}
                                    className={`p-2 rounded-md border ${
                                      isDupExisting
                                        ? 'border-red-300 bg-red-50/40'
                                        : chosen.length > 0
                                        ? 'border-[#0B2545]/30 bg-[#0B2545]/[0.02]'
                                        : 'border-slate-200 bg-slate-50/50'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2 mb-1.5">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-[11px] font-mono font-semibold text-[#0B2545]">
                                          {formatDateDDMMYYYY(d)}
                                        </span>
                                        {daySheetByDate.get(d)?.ipmApplicationNo && (
                                          <span className="px-1.5 py-0.5 rounded bg-[#FEF9C3] border border-[#EAB308]/40 font-mono text-[10px] font-semibold text-amber-900">
                                            App No. {daySheetByDate.get(d)!.ipmApplicationNo}
                                          </span>
                                        )}
                                      </div>
                                      <span className="text-[10px] font-mono text-slate-500 shrink-0">
                                        {chosen.length} / 6
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap gap-1">
                                      {(row.shiftMode === 'MORNING'
                                        ? MORNING_PERIODS
                                        : REGULAR_PERIODS
                                      ).map((p) => {
                                        const active = chosen.includes(p);
                                        return (
                                          <button
                                            key={p}
                                            type="button"
                                            onClick={() => toggleDatePeriod(row.uid, d, p)}
                                            className={`px-2 py-1 rounded border text-[10px] font-mono transition-colors ${
                                              active
                                                ? 'bg-[#0B2545] border-[#0B2545] text-white'
                                                : 'bg-white border-slate-300 text-slate-700 hover:border-slate-400'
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

                          {/* Row-level Inline Validation Errors */}
                          {hasError && (
                            <div className="p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-800 space-y-0.5">
                              {rowErrors.map((msg, i) => (
                                <div key={i}>• {msg}</div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </form>
            )}
          </>
        )}
      </div>

      {/* Sticky Footer Bar */}
      {info && info.inviteOpen && user && isChristUser && !receipt && (
        <div className="fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-300 px-4 lg:px-8 py-3 shadow-lg">
          <div className="max-w-[1320px] mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-slate-700">
              <span>
                <strong className="font-mono text-[#0B2545]">{validation.memberCount}</strong>{' '}
                Member{validation.memberCount === 1 ? '' : 's'}
              </span>
              <span className="text-slate-300">·</span>
              <span>
                <strong className="font-mono text-[#0B2545]">
                  {validation.totalStudentDays}
                </strong>{' '}
                Total Student-Days
              </span>
              <span className="text-slate-300">·</span>
              <span className={validation.flaggedBelow75Rows > 0 ? 'text-amber-800' : ''}>
                <strong className="font-mono">{validation.flaggedBelow75Rows}</strong> Flagged
                &lt;75%
              </span>
              <span className="text-slate-300">·</span>
              <span className={validation.totalErrors > 0 ? 'text-red-700 font-semibold' : 'text-emerald-700'}>
                <strong className="font-mono">{validation.totalErrors}</strong> Validation Error
                {validation.totalErrors === 1 ? '' : 's'}
              </span>
            </div>

            <button
              type="submit"
              form="team-join-form"
              disabled={submitting || validation.totalErrors > 0 || validation.totalStudentDays === 0}
              className="px-5 py-2.5 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
            >
              {submitting
                ? `Submitting ${validation.totalStudentDays} row(s)...`
                : `Submit Team Details (${validation.totalStudentDays} row${
                    validation.totalStudentDays === 1 ? '' : 's'
                  })`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
