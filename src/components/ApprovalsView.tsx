import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, RotateCcw, ShieldAlert, X, XCircle } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { EnrichedBatch, SessionUser } from '../lib/types';
import { ACTIVITY_CATEGORY_LABELS, formatDateDDMMYYYY } from '../lib/validation';
import { ENTRY_STATE_LABELS, formatDateRange, formatIST } from '../lib/utils';
import { Below75Flag, StatusTag } from './StatusTag';

interface ApprovalsQueueProps {
  user: SessionUser;
  batches: EnrichedBatch[];
  onNavigate: (path: string) => void;
}

export function ApprovalsQueueView({ user, batches, onNavigate }: ApprovalsQueueProps) {
  const queue = useMemo(() => {
    return batches.filter((b) => {
      if (user.role === 'FACULTY_COORDINATOR') {
        return b.status === 'PENDING_L1_PRE' || b.status === 'PENDING_L1_POST';
      }
      if (user.role === 'ASSOCIATE_HOD') {
        return (
          b.status === 'PENDING_L2_PRE' ||
          b.status === 'PENDING_L2_DELTA' ||
          b.status === 'EXPIRED_LOCKED'
        );
      }
      return false;
    });
  }, [batches, user.role]);

  const otherActive = useMemo(() => {
    const queueIds = new Set(queue.map((q) => q.id));
    return batches.filter((b) => !queueIds.has(b.id));
  }, [batches, queue]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0B2545]">
          {user.role === 'ASSOCIATE_HOD'
            ? 'Associate HoD Approval Queue'
            : 'Faculty Coordinator Review Queue'}
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          {user.role === 'ASSOCIATE_HOD'
            ? 'Grant L2 pre-approval (digitally verified & locked), review post-event additions, and handle late override requests.'
            : 'First-to-approve L1 routing: whichever mapped coordinator signs off first advances the batch to the Associate HoD.'}
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 text-sm font-bold text-[#0B2545]">
          Pending Your Decision ({queue.length})
        </div>
        {queue.length === 0 ? (
          <div className="py-12 px-4 text-center text-sm text-slate-500">
            All caught up — no batches currently require your approval.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {queue.map((b) => (
              <div
                key={b.id}
                className="p-4 lg:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#0B2545]">{b.eventName}</span>
                    <StatusTag status={b.status} short />
                  </div>
                  <div className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-x-2">
                    <span className="font-mono font-semibold">{b.batchCode}</span>
                    <span>·</span>
                    <span>{b.clubName}</span>
                    <span>·</span>
                    <span>{formatDateRange(b.eventStartDate, b.eventEndDate)}</span>
                    <span>·</span>
                    <span className="font-mono tabular-nums">
                      {b.metrics.totalStudents} students ({b.metrics.activeRows} rows)
                    </span>
                    {b.metrics.below75Count > 0 && (
                      <>
                        <span>·</span>
                        <span className="font-semibold text-amber-800">
                          {b.metrics.below75Count} below 75%
                        </span>
                      </>
                    )}
                    {b.metrics.addedCount > 0 && (
                      <>
                        <span>·</span>
                        <span className="font-semibold text-violet-700">
                          +{b.metrics.addedCount} added post-event
                        </span>
                      </>
                    )}
                    {(b.daySheets ?? []).some((s) => s.ipmApplicationNo) && (
                      <>
                        <span>·</span>
                        <span className="font-mono font-semibold text-amber-900 bg-[#FEF9C3] px-1.5 py-0.5 rounded">
                          {(b.daySheets ?? [])
                            .map((s) => s.ipmApplicationNo)
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 mt-1 truncate">{b.purpose}</div>
                </div>
                <button
                  onClick={() => onNavigate(`/approvals/${b.id}`)}
                  className="px-4 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  Open Decision Screen
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {otherActive.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-600">
            All Visible Batches (Read-Only Reference)
          </div>
          <div className="divide-y divide-slate-100">
            {otherActive.slice(0, 10).map((b) => (
              <div
                key={b.id}
                className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900">{b.eventName}</span>
                  <span className="text-slate-500 ml-2 font-mono">{b.batchCode}</span>
                  <span className="text-slate-500 ml-2">{b.clubName}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusTag status={b.status} short />
                  <button
                    onClick={() => onNavigate(`/batches/${b.id}`)}
                    className="px-2.5 py-1 rounded border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold"
                  >
                    View
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface ApprovalDecisionProps {
  batchId: string;
  user: SessionUser;
  onNavigate: (path: string) => void;
  onBatchUpdated: () => void;
}

export function ApprovalDecisionView({
  batchId,
  user,
  onNavigate,
  onBatchUpdated,
}: ApprovalDecisionProps) {
  const [batch, setBatch] = useState<EnrichedBatch | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filterFlagged, setFilterFlagged] = useState(false);
  const [filterDelta, setFilterDelta] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [modal, setModal] = useState<
    null | 'APPROVE' | 'REQUEST_CHANGES' | 'REJECT' | 'LATE_OVERRIDE'
  >(null);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ batch: EnrichedBatch }>(`/api/batches/${batchId}`);
      setBatch(res.batch);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load batch.');
    } finally {
      setLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    void load();
  }, [load]);

  const dateSheets = useMemo(() => {
    if (!batch) return [];
    if (batch.daySheets && batch.daySheets.length > 0) {
      return [...batch.daySheets].sort((a, b) => a.claimDate.localeCompare(b.claimDate));
    }
    const dates = Array.from(new Set((batch.entries ?? []).map((e) => e.claimDate))).sort();
    return dates.map((d, idx) => {
      const rows = (batch.entries ?? []).filter((e) => e.claimDate === d);
      const active = rows.filter(
        (e) => e.entryStatus !== 'REMOVED_BY_APPROVER' && e.entryStatus !== 'REMOVED_POST_EVENT'
      );
      return {
        id: d,
        batchId: batch.id,
        claimDate: d,
        sheetCode: `${batch.batchCode}-D${idx + 1}`,
        ipmApplicationNo: null,
        kpEnteredBy: null,
        kpEnteredAt: null,
        studentCount: new Set(active.map((e) => e.regNo)).size,
        activeRows: active.length,
        totalRows: rows.length,
        flaggedCount: active.filter((e) => e.isBelow75Flag).length,
        removedCount: rows.length - active.length,
        addedCount: rows.filter((e) => e.entryStatus === 'ADDED_POST_EVENT').length,
        createdAt: '',
        updatedAt: '',
      };
    });
  }, [batch]);

  useEffect(() => {
    if (dateSheets.length === 0) return;
    setSelectedDate((prev) =>
      prev && dateSheets.some((s) => s.claimDate === prev) ? prev : dateSheets[0].claimDate
    );
  }, [dateSheets]);

  const handleExclude = async (entryId: string) => {
    if (!batch) return;
    setError(null);
    try {
      const res = await apiRequest<{ batch: EnrichedBatch }>(
        `/api/batches/${batch.id}/entries/${entryId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            action: 'EXCLUDE_BY_APPROVER',
            reason: 'Excluded by approver during review (below 75% / policy check).',
          }),
        }
      );
      setBatch(res.batch);
      setNotice('Student row excluded from this batch.');
      onBatchUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not exclude row.');
    }
  };

  const approveAction = useMemo(() => {
    if (!batch) return null;
    if (batch.status === 'PENDING_L1_PRE' && user.role === 'FACULTY_COORDINATOR') {
      return 'L1_PRE_APPROVE';
    }
    if (batch.status === 'PENDING_L2_PRE' && user.role === 'ASSOCIATE_HOD') {
      return 'L2_PRE_APPROVE';
    }
    if (batch.status === 'PENDING_L1_POST' && user.role === 'FACULTY_COORDINATOR') {
      return 'L1_POST_VERIFY';
    }
    if (batch.status === 'PENDING_L2_DELTA' && user.role === 'ASSOCIATE_HOD') {
      return 'L2_DELTA_APPROVE';
    }
    return null;
  }, [batch, user.role]);

  const canReviewChanges =
    batch &&
    ((user.role === 'FACULTY_COORDINATOR' &&
      (batch.status === 'PENDING_L1_PRE' || batch.status === 'PENDING_L1_POST')) ||
      (user.role === 'ASSOCIATE_HOD' &&
        (batch.status === 'PENDING_L2_PRE' || batch.status === 'PENDING_L2_DELTA')));

  const handleCommitModal = async () => {
    if (!batch || !modal) return;
    setSubmitting(true);
    setError(null);
    try {
      let action = '';
      if (modal === 'APPROVE' && approveAction) action = approveAction;
      else if (modal === 'REQUEST_CHANGES') {
        action =
          batch.status === 'PENDING_L1_POST' || batch.status === 'PENDING_L2_DELTA'
            ? 'REQUEST_CHANGES_POST'
            : 'REQUEST_CHANGES_PRE';
      } else if (modal === 'REJECT') action = 'REJECT';
      else if (modal === 'LATE_OVERRIDE') action = 'LATE_OVERRIDE';

      const res = await apiRequest<{ batch: EnrichedBatch }>(
        `/api/batches/${batch.id}/transition`,
        {
          method: 'POST',
          body: JSON.stringify({ action, comment }),
        }
      );
      setBatch(res.batch);
      setModal(null);
      setComment('');
      setNotice('Decision recorded in immutable audit log.');
      onBatchUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Decision failed.');
      setModal(null);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="py-12 text-sm text-slate-500">Loading review screen...</div>;
  }

  if (!batch) {
    return <div className="p-6 bg-white border border-slate-200 rounded-lg text-sm">{error}</div>;
  }

  const activeSheet =
    dateSheets.find((s) => s.claimDate === selectedDate) ?? dateSheets[0] ?? null;

  const displayedEntries = (batch.entries ?? []).filter((e) => {
    if (activeSheet && e.claimDate !== activeSheet.claimDate) return false;
    if (filterFlagged && !e.isBelow75Flag) return false;
    if (filterDelta && e.entryStatus !== 'ADDED_POST_EVENT') return false;
    return true;
  });

  const isPostView =
    batch.status === 'PENDING_L1_POST' ||
    batch.status === 'PENDING_L2_DELTA' ||
    batch.status === 'READY_FOR_OFFICE' ||
    batch.status === 'ENTERED_IN_KP';

  return (
    <div className="space-y-5">
      {/* Sticky Top Decision Card */}
      <div className="sticky top-14 z-20 bg-white border border-slate-200 rounded-lg p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-[#0B2545]">{batch.eventName}</h1>
              <StatusTag status={batch.status} />
            </div>
            <div className="mt-1 text-xs text-slate-600 flex flex-wrap items-center gap-x-2">
              <span className="font-mono font-semibold">{batch.batchCode}</span>
              <span>·</span>
              <span>{batch.clubName}</span>
              <span>·</span>
              <span>{ACTIVITY_CATEGORY_LABELS[batch.activityType]}</span>
              <span>·</span>
              <span>{formatDateRange(batch.eventStartDate, batch.eventEndDate)}</span>
              <span>·</span>
              <span className="font-mono tabular-nums">
                {batch.metrics.totalStudents} Students ({batch.metrics.activeRows} Student-Days)
              </span>
              {dateSheets.some((s) => s.ipmApplicationNo) ? (
                <>
                  <span>·</span>
                  <span className="font-mono font-semibold text-amber-900 bg-[#FEF9C3] px-1.5 py-0.5 rounded">
                    IPM{' '}
                    {dateSheets
                      .filter((s) => s.ipmApplicationNo)
                      .map((s) => s.ipmApplicationNo)
                      .join(', ')}
                  </span>
                </>
              ) : batch.ipmApplicationNo ? (
                <>
                  <span>·</span>
                  <span className="font-mono font-semibold text-[#0B2545]">
                    IPM {batch.ipmApplicationNo}
                  </span>
                </>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {batch.status === 'EXPIRED_LOCKED' && user.role === 'ASSOCIATE_HOD' && (
              <button
                onClick={() => {
                  setComment(batch.lateOverrideRequestedReason ?? '');
                  setModal('LATE_OVERRIDE');
                }}
                className="px-4 py-2 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap"
              >
                Grant 24h Late Override
              </button>
            )}
            {canReviewChanges && (
              <>
                <button
                  onClick={() => {
                    setComment('');
                    setModal('REQUEST_CHANGES');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Request Edits</span>
                </button>
                <button
                  onClick={() => {
                    setComment('');
                    setModal('REJECT');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-700 whitespace-nowrap"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Reject</span>
                </button>
              </>
            )}
            {approveAction && (
              <button
                onClick={() => {
                  setComment('');
                  setModal('APPROVE');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {approveAction === 'L2_PRE_APPROVE'
                    ? 'Grant Pre-Approval & Seal'
                    : approveAction === 'L2_DELTA_APPROVE'
                    ? 'Approve Added Delta Rows'
                    : approveAction === 'L1_POST_VERIFY'
                    ? 'Verify Post-Event Roster'
                    : 'Approve L1'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Risk & Policy Summary Bar */}
        <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs">
          {batch.metrics.below75Count === 0 ? (
            <span className="px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium">
              All {batch.metrics.totalStudents} students ≥ 75% physical attendance
            </span>
          ) : (
            <button
              onClick={() => setFilterFlagged((f) => !f)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border font-semibold transition-colors ${
                filterFlagged
                  ? 'bg-amber-600 border-amber-600 text-white'
                  : 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>
                {batch.metrics.below75Count} row(s) below 75% —{' '}
                {filterFlagged ? 'Showing Flagged' : 'Filter Flagged'}
              </span>
            </button>
          )}

          {isPostView && (
            <button
              onClick={() => setFilterDelta((f) => !f)}
              className={`px-2.5 py-1 rounded border font-semibold transition-colors ${
                filterDelta
                  ? 'bg-violet-700 border-violet-700 text-white'
                  : 'bg-violet-50 border-violet-200 text-violet-800 hover:bg-violet-100'
              }`}
            >
              Diff vs Pre-Approved: {batch.metrics.activeRows} Active · {batch.metrics.removedCount} Removed · {batch.metrics.addedCount} Added
            </button>
          )}

          {batch.l1PreApprovedBy && (
            <span className="text-slate-500 ml-auto">
              L1: {batch.l1PreApprovedBy} ({formatIST(batch.l1PreApprovedAt)})
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {/* Individual Daily Claim Sheet Tabs (Strictly 1 Date per Sheet) */}
      {dateSheets.length > 0 && (
        <div className="space-y-3">
          {dateSheets.length > 1 && (
            <div className="px-4 py-2.5 rounded-lg bg-[#EEF3F9] border border-[#0B2545]/15 text-xs text-[#0B2545] font-medium">
              Multi-day event — split into <span className="font-bold">{dateSheets.length}</span> individual daily claim sheets (1 date per sheet, each reviewed &amp; submitted separately).
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
            {dateSheets.map((ds) => {
              const isSelected = activeSheet?.claimDate === ds.claimDate;
              return (
                <button
                  key={ds.claimDate}
                  type="button"
                  onClick={() => setSelectedDate(ds.claimDate)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md border text-xs font-semibold transition-colors ${
                    isSelected
                      ? 'bg-[#0B2545] border-[#0B2545] text-white'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="font-mono">{formatDateDDMMYYYY(ds.claimDate)}</span>
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                      isSelected ? 'bg-white/15 text-slate-100' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {ds.sheetCode}
                  </span>
                  <span className={isSelected ? 'text-[#FEF08A]' : 'text-slate-500'}>
                    {ds.activeRows} row{ds.activeRows === 1 ? '' : 's'}
                  </span>
                  {ds.flaggedCount > 0 && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                        isSelected
                          ? 'bg-amber-400 text-[#0B2545]'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {ds.flaggedCount} &lt;75%
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Review Roster Table (Single Active Date Sheet) */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {activeSheet && (
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-bold text-[#0B2545]">
                Claim Sheet: <span className="font-mono">{formatDateDDMMYYYY(activeSheet.claimDate)}</span>
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-mono text-slate-600">{activeSheet.sheetCode}</span>
              <span className="text-slate-400">·</span>
              {activeSheet.ipmApplicationNo ? (
                <span className="font-mono font-semibold text-amber-900 bg-[#FEF9C3] border border-[#EAB308]/40 px-2 py-0.5 rounded">
                  Yellow Form App No.: {activeSheet.ipmApplicationNo}
                </span>
              ) : (
                <span className="font-sans font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                  Legacy draft — Missing App No.
                </span>
              )}
            </div>
            <span className="text-[11px] font-medium text-slate-500">
              {displayedEntries.length} row(s) on this date sheet
            </span>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4 whitespace-nowrap">Reg No</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Student &amp; Class</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Date</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Periods</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Without Claims (%)</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">With Claims (%)</th>
                <th className="py-2.5 px-4 whitespace-nowrap">State</th>
                {canReviewChanges && (
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Action</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {displayedEntries.map((entry) => {
                const isRemoved =
                  entry.entryStatus === 'REMOVED_BY_APPROVER' ||
                  entry.entryStatus === 'REMOVED_POST_EVENT';
                const isAdded = entry.entryStatus === 'ADDED_POST_EVENT';
                return (
                  <tr
                    key={entry.id}
                    className={
                      isRemoved
                        ? 'bg-red-50/40 text-slate-400'
                        : isAdded
                        ? 'bg-violet-50/70'
                        : entry.isBelow75Flag
                        ? 'bg-amber-50/40'
                        : ''
                    }
                  >
                    <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-slate-900">
                      {entry.regNo}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className={`font-semibold ${isRemoved ? 'line-through text-slate-500' : 'text-slate-900'}`}>
                        {entry.studentName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {entry.className} · {entry.roleInEvent}
                      </div>
                      {entry.submittedByEmail && (
                        <div
                          title={`Entered by ${entry.submittedByEmail}`}
                          className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[240px]"
                        >
                          Entered by <span className="font-mono">{entry.submittedByEmail}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                      {formatDateDDMMYYYY(entry.claimDate)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px]">
                      {entry.periods.join(', ')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="inline-flex flex-col items-end gap-0.5">
                        <span className={entry.isBelow75Flag ? 'font-bold text-red-700' : 'text-slate-900'}>
                          {entry.attendanceWithoutClaims.toFixed(1)}%
                        </span>
                        {entry.isBelow75Flag && <Below75Flag compact />}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap text-slate-800">
                      {entry.attendanceWithClaims.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className={ENTRY_STATE_LABELS[entry.entryStatus].className}>
                        {ENTRY_STATE_LABELS[entry.entryStatus].label}
                      </span>
                    </td>
                    {canReviewChanges && (
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {!isRemoved ? (
                          <button
                            onClick={() => void handleExclude(entry.id)}
                            className="px-2.5 py-1 rounded border border-red-200 bg-white hover:bg-red-50 text-[11px] font-semibold text-red-700"
                          >
                            Exclude Row
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">Excluded</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
              {displayedEntries.length === 0 && (
                <tr>
                  <td
                    colSpan={canReviewChanges ? 8 : 7}
                    className="py-10 px-4 text-center text-sm text-slate-500"
                  >
                    No matching entries on this daily claim sheet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <button
        onClick={() => onNavigate('/approvals')}
        className="text-xs font-semibold text-[#0B2545] hover:underline"
      >
        ← Back to Approval Queue
      </button>

      {/* Decision Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="w-full max-w-md bg-white rounded-lg border border-slate-200 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0B2545]">
                {modal === 'APPROVE'
                  ? 'Confirm Identity-Bound Approval'
                  : modal === 'REQUEST_CHANGES'
                  ? 'Request Edits from Club Lead'
                  : modal === 'REJECT'
                  ? 'Reject Batch'
                  : 'Grant 24h Late Override'}
              </h3>
              <button onClick={() => setModal(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              {modal === 'APPROVE' && (
                <p className="text-xs text-slate-700 leading-relaxed">
                  Approving binds your verified institutional identity (<span className="font-mono font-semibold">{user.email}</span>) and exact IST timestamp into the immutable audit log.
                  {approveAction === 'L2_PRE_APPROVE' &&
                    ' The active roster will be digitally locked against tampering and the live QR Gate Pass unlocked.'}
                  {approveAction === 'L1_POST_VERIFY' && batch.metrics.addedCount > 0 &&
                    ' Added post-event rows were detected — this batch will automatically route to the Associate HoD for delta review.'}
                </p>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {modal === 'APPROVE' ? 'Optional note' : 'Required reason / note'}
                </label>
                <textarea
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Enter note for the audit trail..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setModal(null)}
                  className="px-4 py-2 rounded-md border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  disabled={
                    submitting ||
                    ((modal === 'REQUEST_CHANGES' || modal === 'REJECT') && comment.trim().length < 3)
                  }
                  onClick={() => void handleCommitModal()}
                  className={`px-4 py-2 rounded-md text-white text-xs font-semibold disabled:opacity-50 ${
                    modal === 'REJECT'
                      ? 'bg-red-700 hover:bg-red-800'
                      : modal === 'APPROVE'
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-[#0B2545] hover:bg-[#133660]'
                  }`}
                >
                  {submitting ? 'Saving...' : 'Confirm Decision'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
