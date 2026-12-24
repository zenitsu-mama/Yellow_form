import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Plus,
  QrCode,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';
import type { ClaimEntry, EnrichedBatch, SessionUser } from '../lib/types';
import {
  ACTIVITY_CATEGORY_LABELS,
  DOC_CLASS_CODES,
  EVENT_ROLES,
  MORNING_PERIODS,
  PERIOD_LABELS,
  REGULAR_PERIODS,
  enumerateDates,
  formatDateDDMMYYYY,
} from '../lib/validation';
import {
  ACTION_LABELS,
  ENTRY_STATE_LABELS,
  formatCountdown,
  formatDateRange,
  formatIST,
} from '../lib/utils';
import { Below75Flag, StatusTag } from './StatusTag';

interface BatchWorkspaceViewProps {
  batchId: string;
  user: SessionUser;
  onNavigate: (path: string) => void;
  onBatchUpdated: () => void;
}

interface ImportPreviewResult {
  committed: boolean;
  totalRows?: number;
  validCount?: number;
  flaggedBelow75?: number;
  inserted?: number;
  skippedDuplicates?: number;
  errors: { rowNumber: number; regNo: string; message: string }[];
  preview?: ClaimEntry[];
  batch?: EnrichedBatch;
}

export function BatchWorkspaceView({
  batchId,
  user,
  onNavigate,
  onBatchUpdated,
}: BatchWorkspaceViewProps) {
  const [batch, setBatch] = useState<EnrichedBatch | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Add row drawer
  const [showAddRow, setShowAddRow] = useState(false);
  const [shiftMode, setShiftMode] = useState<'REGULAR' | 'MORNING'>('REGULAR');
  const [regNo, setRegNo] = useState('');
  const [studentName, setStudentName] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [className, setClassName] = useState<string>('4BCOMAFA');
  const [roleInEvent, setRoleInEvent] = useState<string>('Volunteer');
  const [claimDate, setClaimDate] = useState('');
  const [periods, setPeriods] = useState<string[]>(['Period9_45AM', 'Period10_45AM']);
  const [withoutPct, setWithoutPct] = useState('82.0');
  const [withPct, setWithPct] = useState('84.5');

  // Import modal
  const [showImport, setShowImport] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importResult, setImportResult] = useState<ImportPreviewResult | null>(null);
  const [importing, setImporting] = useState(false);

  // Post-event IPM input & Late Override
  const [ipmInput, setIpmInput] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [tick, setTick] = useState(0);

  const loadBatch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ batch: EnrichedBatch }>(`/api/batches/${batchId}`);
      setBatch(res.batch);
      setIpmInput(res.batch.ipmApplicationNo ?? '');
      const allowed = enumerateDates(res.batch.eventStartDate, res.batch.eventEndDate);
      if (allowed.length > 0) setClaimDate((prev) => (prev && allowed.includes(prev) ? prev : allowed[0]));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load batch.');
    } finally {
      setLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    void loadBatch();
  }, [loadBatch]);

  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 60000);
    return () => clearInterval(timer);
  }, []);

  const allowedDates = useMemo(
    () => (batch ? enumerateDates(batch.eventStartDate, batch.eventEndDate) : []),
    [batch]
  );

  const countdown = useMemo(() => {
    void tick;
    return batch ? formatCountdown(batch.postDeadlineAt) : null;
  }, [batch, tick]);

  const isLeadOwner =
    batch &&
    ((user.role === 'CLUB_LEAD' && user.clubId === batch.clubId) ||
      user.role === 'ASSOCIATE_HOD' ||
      user.role === 'DOC_OFFICE_ADMIN');

  const canEditRows =
    batch &&
    isLeadOwner &&
    ['DRAFT', 'CHANGES_REQUESTED_PRE', 'PRE_APPROVED', 'CHANGES_REQUESTED_POST'].includes(
      batch.status
    );

  const isPreStage =
    batch && (batch.status === 'DRAFT' || batch.status === 'CHANGES_REQUESTED_PRE');
  const isPostStage =
    batch &&
    (batch.status === 'PRE_APPROVED' ||
      batch.status === 'CHANGES_REQUESTED_POST' ||
      batch.status === 'EXPIRED_LOCKED');

  const togglePeriod = (p: string) => {
    setPeriods((prev) => {
      if (prev.includes(p)) return prev.filter((x) => x !== p);
      if (prev.length >= 6) return prev;
      return [...prev, p];
    });
  };

  const handleCopyInvite = async () => {
    if (!batch) return;
    const url = `${window.location.origin}/join/${batch.inviteToken}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setNotice(`Share this link: ${url}`);
    }
  };

  const handleToggleInvite = async () => {
    if (!batch) return;
    setError(null);
    try {
      const res = await apiRequest<{ batch: EnrichedBatch }>(`/api/batches/${batch.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ inviteOpen: !batch.inviteOpen }),
      });
      setBatch(res.batch);
      setNotice(res.batch.inviteOpen ? 'Volunteer self-entry link reopened.' : 'Self-entry link closed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle invite link.');
    }
  };

  const handleAddRow = async (e: FormEvent) => {
    e.preventDefault();
    if (!batch) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ batch: EnrichedBatch }>(`/api/batches/${batch.id}/entries`, {
        method: 'POST',
        body: JSON.stringify({
          regNo,
          studentName,
          studentEmail: studentEmail || null,
          className,
          roleInEvent,
          claimDate,
          periods,
          attendanceWithoutClaims: Number(withoutPct),
          attendanceWithClaims: Number(withPct),
        }),
      });
      setBatch(res.batch);
      setRegNo('');
      setStudentName('');
      setStudentEmail('');
      setShowAddRow(false);
      setNotice(
        batch.status === 'PRE_APPROVED'
          ? 'Added post-event row — tagged ADDED_POST_EVENT and will require Associate HoD delta approval.'
          : 'Roster row added.'
      );
      onBatchUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add row.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRow = async (entryId: string) => {
    if (!batch) return;
    setError(null);
    try {
      const res = await apiRequest<{ batch: EnrichedBatch }>(
        `/api/batches/${batch.id}/entries/${entryId}`,
        { method: 'DELETE' }
      );
      setBatch(res.batch);
      onBatchUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove row.');
    }
  };

  const handleToggleAttendance = async (entryId: string) => {
    if (!batch) return;
    setError(null);
    try {
      const res = await apiRequest<{ batch: EnrichedBatch }>(
        `/api/batches/${batch.id}/entries/${entryId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ action: 'TOGGLE_ATTENDANCE' }),
        }
      );
      setBatch(res.batch);
      onBatchUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not toggle attendance.');
    }
  };

  const handleImportPreview = async (commit: boolean) => {
    if (!batch || !importFile) return;
    setImporting(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('file', importFile);
      const res = await apiRequest<ImportPreviewResult>(
        `/api/batches/${batch.id}/import?commit=${commit ? 'true' : 'false'}`,
        { method: 'POST', body: formData }
      );
      setImportResult(res);
      if (commit && res.batch) {
        setBatch(res.batch);
        setShowImport(false);
        setImportFile(null);
        setImportResult(null);
        setNotice(`Imported ${res.inserted ?? 0} row(s) (${res.skippedDuplicates ?? 0} duplicates skipped).`);
        onBatchUpdated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadSampleCsv = () => {
    if (!batch) return;
    const d1 = formatDateDDMMYYYY(batch.eventStartDate);
    const csv = [
      'Reg No,Student name,Student Email,Class Name,Role,Date,Periods,Current Percentage (without Claims),Attendance with Claims',
      `2419001,Karan Mehta,karan.mehta@christuniversity.in,4BCOMAFA,Logistics,${d1},Period9_45AM|Period10_45AM|Period11_45AM,84.50,87.10`,
      `2419002,Meghna Nair,meghna.nair@christuniversity.in,4BCOMH,Volunteer,${d1},Period7AM|Period8AM|Period9AM,72.00,76.30`,
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DoC_Roster_Sample_${batch.batchCode}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleTransition = async (action: string, extra: Record<string, unknown> = {}) => {
    if (!batch) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ batch: EnrichedBatch }>(
        `/api/batches/${batch.id}/transition`,
        {
          method: 'POST',
          body: JSON.stringify({ action, ...extra }),
        }
      );
      setBatch(res.batch);
      setNotice(`Action completed: ${action.replace(/_/g, ' ')}.`);
      setOverrideReason('');
      onBatchUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transition failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveIpmOnly = async () => {
    if (!batch) return;
    setError(null);
    try {
      const res = await apiRequest<{ batch: EnrichedBatch }>(`/api/batches/${batch.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ipmApplicationNo: ipmInput }),
      });
      setBatch(res.batch);
      setNotice('Physical Yellow Form IPM Application No. saved.');
      onBatchUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid IPM Application No.');
    }
  };

  const handleDownloadPdf = async (type: 'gate_pass' | 'office_cover' | 'student_copy') => {
    if (!batch) return;
    setError(null);
    try {
      await downloadAuthenticatedFile(
        `/api/batches/${batch.id}/export-pdf?type=${type}`,
        `${batch.batchCode}_${type}.pdf`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download PDF.');
    }
  };

  if (loading) {
    return <div className="py-12 text-sm text-slate-500">Loading claim batch workspace...</div>;
  }

  if (!batch) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
        <div className="text-base font-semibold text-slate-900">{error || 'Batch not found'}</div>
        <button
          onClick={() => onNavigate('/dashboard')}
          className="mt-4 px-4 py-2 rounded-md bg-[#0B2545] text-white text-sm font-semibold"
        >
          Back to Dashboard
        </button>
      </div>
    );
  }

  const overlapsByEntryId = new Map<string, string[]>();
  for (const ov of batch.overlaps ?? []) {
    if (!ov.entryId) continue;
    const list = overlapsByEntryId.get(ov.entryId) ?? [];
    list.push(`Overlap with ${ov.overlappingEventName} (${ov.overlappingPeriods.join(', ')})`);
    overlapsByEntryId.set(ov.entryId, list);
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 lg:p-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-[#0B2545]">
                {batch.eventName}
              </h1>
              <StatusTag status={batch.status} />
            </div>
            <div className="mt-2 text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-mono font-semibold text-[#0B2545]">{batch.batchCode}</span>
              <span aria-hidden="true">·</span>
              <span>{batch.clubName}</span>
              <span aria-hidden="true">·</span>
              <span>{ACTIVITY_CATEGORY_LABELS[batch.activityType]}</span>
              <span aria-hidden="true">·</span>
              <span>{formatDateRange(batch.eventStartDate, batch.eventEndDate)}</span>
              {batch.ipmApplicationNo && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-amber-900 bg-[#FEF9C3] px-1.5 py-0.5 rounded">
                    IPM {batch.ipmApplicationNo}
                  </span>
                </>
              )}
            </div>
            <p className="mt-2.5 text-sm text-slate-700 max-w-3xl">{batch.purpose}</p>
            {batch.preApprovalHash && (
              <div className="mt-2 text-[11px] font-mono text-slate-500">
                Pre-Approval SHA-256: {batch.preApprovalHash.slice(0, 24)}...
                {batch.finalApprovalHash && (
                  <span className="ml-3">Final Seal: {batch.finalApprovalHash.slice(0, 24)}...</span>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {(batch.status === 'PRE_APPROVED' ||
              batch.status === 'PENDING_L1_POST' ||
              batch.status === 'PENDING_L2_DELTA' ||
              batch.status === 'READY_FOR_OFFICE' ||
              batch.status === 'ENTERED_IN_KP') && (
              <>
                <button
                  onClick={() => void handleDownloadPdf('gate_pass')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B2545] whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Gate Pass PDF</span>
                </button>
                <button
                  onClick={() => onNavigate(`/verify/${batch.batchCode}`)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B2545] whitespace-nowrap"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Live QR Verify</span>
                </button>
              </>
            )}

            {batch.status === 'ENTERED_IN_KP' && (
              <button
                onClick={() => void handleDownloadPdf('student_copy')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-emerald-700 hover:bg-emerald-800 text-xs font-semibold text-white whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Student Copy PDF</span>
              </button>
            )}

            {isPreStage && isLeadOwner && (
              <button
                disabled={submitting || batch.metrics.activeRows === 0}
                onClick={() => void handleTransition('SUBMIT_PRE')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Submit for L1 Pre-Approval</span>
              </button>
            )}
          </div>
        </div>

        {batch.lastComment && (
          <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">Latest note:</span> {batch.lastComment}
          </div>
        )}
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

      {/* Stage 6: Post-Event Verification & Hybrid IPM Binding Panel */}
      {isPostStage && isLeadOwner && (
        <div
          className={`border rounded-lg p-5 space-y-4 ${
            batch.status === 'EXPIRED_LOCKED'
              ? 'bg-red-50 border-red-200'
              : 'bg-[#FEF9C3]/55 border-[#EAB308]/50'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[#0B2545]">
              <Clock className="w-4 h-4" />
              <span>
                {batch.status === 'EXPIRED_LOCKED'
                  ? '3-Day Post-Event Deadline Expired (Locked)'
                  : `Post-Event Verification · ${countdown?.label ?? ''}`}
              </span>
            </div>
            <div className="text-xs font-mono text-slate-700">
              Deadline: {formatIST(batch.postDeadlineAt)}
            </div>
          </div>

          {batch.status === 'EXPIRED_LOCKED' ? (
            <div className="space-y-3 pt-2 border-t border-red-200">
              <p className="text-xs text-red-900">
                Submit a reason below to request a 24-hour Late Override from the Associate HoD.
              </p>
              {batch.lateOverrideRequestedReason && (
                <div className="text-xs text-red-800 font-medium">
                  Pending request: “{batch.lateOverrideRequestedReason}”
                </div>
              )}
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Reason for missing the 3-day window..."
                  className="flex-1 h-9 px-3 rounded-md border border-red-300 bg-white text-sm"
                />
                <button
                  disabled={submitting}
                  onClick={() =>
                    void handleTransition('REQUEST_LATE_OVERRIDE', { comment: overrideReason })
                  }
                  className="px-4 py-2 rounded-md bg-red-700 hover:bg-red-800 text-white text-xs font-semibold whitespace-nowrap"
                >
                  Request Late Override
                </button>
              </div>
            </div>
          ) : (
            <div className="grid lg:grid-cols-12 gap-4 items-end pt-2 border-t border-[#EAB308]/30">
              <div className="lg:col-span-5">
                <label className="block text-xs font-semibold text-[#0B2545] mb-1">
                  Physical Yellow Form IPM Application No. (7 Digits)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={7}
                    value={ipmInput}
                    onChange={(e) => setIpmInput(e.target.value.replace(/\D/g, ''))}
                    placeholder="e.g. 2604792"
                    className="flex-1 h-10 px-3 rounded-md border border-slate-300 bg-white font-mono text-sm tracking-wider"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveIpmOnly()}
                    className="px-3 h-10 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B2545] whitespace-nowrap"
                  >
                    Save No.
                  </button>
                </div>
                <p className="text-[11px] text-slate-700 mt-1">
                  Enter the red pre-printed number on the top-right of the physical Yellow Form picked up from the DoC Office.
                </p>
              </div>
              <div className="lg:col-span-4 text-xs text-slate-700">
                Toggle any absent volunteer below as <span className="font-semibold">No-Show</span>. Removals clear through your Faculty Coordinator; newly added students or periods automatically flag for Associate HoD delta review.
              </div>
              <div className="lg:col-span-3 flex lg:justify-end">
                <button
                  disabled={submitting}
                  onClick={() =>
                    void handleTransition('SUBMIT_POST', { ipmApplicationNo: ipmInput })
                  }
                  className="w-full lg:w-auto px-4 py-2.5 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap"
                >
                  Submit Post-Event Verification
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Dual-Mode Intake Toolbar */}
      {isPreStage && isLeadOwner && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => void handleCopyInvite()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] text-white text-xs font-semibold whitespace-nowrap"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedLink ? 'Copied Self-Entry Link' : 'Copy Volunteer Self-Entry Link'}</span>
            </button>
            <button
              onClick={() => onNavigate(`/join/${batch.inviteToken}`)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Preview Form</span>
            </button>
            <button
              onClick={() => void handleToggleInvite()}
              className="px-3 py-2 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Link: {batch.inviteOpen ? 'Open (Click to close)' : 'Closed (Click to open)'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                setImportResult(null);
                setImportFile(null);
                setShowImport(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B2545] whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload CSV / XLSX</span>
            </button>
            <button
              onClick={() => setShowAddRow(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B2545] whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Row Manually</span>
            </button>
          </div>
        </div>
      )}

      {/* Allow adding late volunteer row post-event to demonstrate Delta Flagging */}
      {isPostStage && batch.status !== 'EXPIRED_LOCKED' && isLeadOwner && (
        <div className="flex justify-end">
          <button
            onClick={() => setShowAddRow(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-violet-300 bg-violet-50 hover:bg-violet-100 text-xs font-semibold text-violet-800 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Post-Event Row (Triggers HoD Delta)</span>
          </button>
        </div>
      )}

      {/* Live Validation Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">Total Students</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#0B2545]">
            {batch.metrics.totalStudents}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">Active Student-Days</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#0B2545]">
            {batch.metrics.activeRows}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">Flagged &lt;75% Physical</div>
          <div
            className={`text-lg font-bold font-mono tabular-nums ${
              batch.metrics.below75Count > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {batch.metrics.below75Count}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">Cross-Club Overlaps</div>
          <div
            className={`text-lg font-bold font-mono tabular-nums ${
              (batch.overlaps?.length ?? 0) > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {batch.overlaps?.length ?? 0}
          </div>
        </div>
      </div>

      {/* Interactive Roster Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#0B2545]">Roster Entries</h2>
          <div className="text-xs text-slate-500">
            {batch.metrics.removedCount > 0 && `${batch.metrics.removedCount} removed · `}
            {batch.metrics.addedCount > 0 && `${batch.metrics.addedCount} added post-event`}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4 whitespace-nowrap">Reg No</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Student &amp; Class</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Date</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Periods</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Att. % (Cur / Claim)</th>
                <th className="py-2.5 px-4 whitespace-nowrap">State</th>
                {canEditRows && <th className="py-2.5 px-4 whitespace-nowrap text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {(batch.entries ?? []).map((entry) => {
                const isRemoved =
                  entry.entryStatus === 'REMOVED_BY_APPROVER' ||
                  entry.entryStatus === 'REMOVED_POST_EVENT';
                const isAdded = entry.entryStatus === 'ADDED_POST_EVENT';
                const rowWarnings = overlapsByEntryId.get(entry.id) ?? [];

                return (
                  <tr
                    key={entry.id}
                    className={
                      isRemoved
                        ? 'bg-red-50/40 text-slate-400'
                        : isAdded
                        ? 'bg-violet-50/60'
                        : 'hover:bg-slate-50'
                    }
                  >
                    <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {entry.regNo}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className={`font-semibold ${isRemoved ? 'line-through text-slate-500' : 'text-slate-900'}`}>
                        {entry.studentName}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {entry.className} · {entry.roleInEvent}
                      </div>
                      {rowWarnings.map((w, i) => (
                        <div
                          key={i}
                          className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-red-700"
                        >
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                      {formatDateDDMMYYYY(entry.claimDate)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px]">
                      {entry.periods.join(', ')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className={entry.isBelow75Flag ? 'font-bold text-amber-800' : 'text-slate-900'}>
                        {entry.attendanceWithoutClaims.toFixed(1)}%
                      </span>
                      <span className="text-slate-400 mx-1">/</span>
                      <span className="text-slate-700">
                        {entry.attendanceWithClaims.toFixed(1)}%
                      </span>
                      {entry.isBelow75Flag && (
                        <div className="mt-0.5">
                          <Below75Flag compact />
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className={ENTRY_STATE_LABELS[entry.entryStatus].className}>
                        {ENTRY_STATE_LABELS[entry.entryStatus].label}
                      </span>
                    </td>
                    {canEditRows && (
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {isPreStage ? (
                          <button
                            onClick={() => void handleDeleteRow(entry.id)}
                            title="Delete row"
                            className="p-1.5 rounded text-slate-400 hover:text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            onClick={() => void handleToggleAttendance(entry.id)}
                            className={`px-2.5 py-1 rounded border text-[11px] font-semibold transition-colors ${
                              isRemoved
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                : 'border-red-200 bg-white text-red-700 hover:bg-red-50'
                            }`}
                          >
                            {isRemoved ? 'Mark Present' : 'Mark No-Show'}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
              {(batch.entries ?? []).length === 0 && (
                <tr>
                  <td
                    colSpan={canEditRows ? 7 : 6}
                    className="py-10 px-4 text-center text-sm text-slate-500"
                  >
                    No volunteer entries yet. Share the Self-Entry Link, upload a CSV/XLSX roster, or add a row manually.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Immutable Audit Trail */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200">
          <h2 className="text-sm font-bold text-[#0B2545]">Immutable Audit Trail</h2>
        </div>
        <div className="divide-y divide-slate-100">
          {(batch.auditLogs ?? []).map((log) => (
            <div key={log.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div>
                <div className="font-semibold text-slate-900">
                  {ACTION_LABELS[log.action] ?? log.action}
                </div>
                <div className="text-slate-600 mt-0.5">
                  <span className="font-mono">{log.actorEmail}</span>
                  {log.comment ? ` · “${log.comment}”` : ''}
                </div>
                {log.rosterHash && (
                  <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                    SHA-256: {log.rosterHash.slice(0, 32)}...
                  </div>
                )}
              </div>
              <div className="font-mono text-[11px] text-slate-500 whitespace-nowrap">
                {formatIST(log.createdAt)}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Add Row Modal */}
      {showAddRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="w-full max-w-lg bg-white rounded-lg border border-slate-200 shadow-xl overflow-hidden max-h-[92vh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0B2545]">Add Student-Day Entry</h3>
              <button onClick={() => setShowAddRow(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddRow} className="p-5 space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Register No. (7 digits)
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={7}
                    inputMode="numeric"
                    value={regNo}
                    onChange={(e) => setRegNo(e.target.value.replace(/\D/g, ''))}
                    placeholder="2411205"
                    className="w-full h-9 px-3 border border-slate-300 rounded-md font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Class Name</label>
                  <select
                    value={className}
                    onChange={(e) => setClassName(e.target.value)}
                    className="w-full h-9 px-3 border border-slate-300 rounded-md text-sm bg-white"
                  >
                    {DOC_CLASS_CODES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Student Name</label>
                  <input
                    type="text"
                    required
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="Full Name"
                    className="w-full h-9 px-3 border border-slate-300 rounded-md text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Student Email (optional)
                  </label>
                  <input
                    type="email"
                    value={studentEmail}
                    onChange={(e) => setStudentEmail(e.target.value)}
                    placeholder="name@christuniversity.in"
                    className="w-full h-9 px-3 border border-slate-300 rounded-md text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Role</label>
                  <select
                    value={roleInEvent}
                    onChange={(e) => setRoleInEvent(e.target.value)}
                    className="w-full h-9 px-3 border border-slate-300 rounded-md text-sm bg-white"
                  >
                    {EVENT_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
                  <select
                    value={claimDate}
                    onChange={(e) => setClaimDate(e.target.value)}
                    className="w-full h-9 px-3 border border-slate-300 rounded-md font-mono text-sm bg-white"
                  >
                    {allowedDates.map((d) => (
                      <option key={d} value={d}>
                        {formatDateDDMMYYYY(d)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Att % (Now)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      required
                      value={withoutPct}
                      onChange={(e) => setWithoutPct(e.target.value)}
                      className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">With Claims</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      required
                      value={withPct}
                      onChange={(e) => setWithPct(e.target.value)}
                      className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                    />
                  </div>
                </div>
              </div>

              {Number(withoutPct) < 75 && (
                <div className="p-2.5 rounded bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  Attendance below 75% will be soft-flagged for Faculty Coordinator and Associate HoD review (submission is not blocked).
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold text-slate-700">
                    Missed Periods ({periods.length} / 6 max)
                  </label>
                  <div className="flex p-0.5 bg-slate-100 rounded text-[11px]">
                    <button
                      type="button"
                      onClick={() => setShiftMode('MORNING')}
                      className={`px-2 py-0.5 rounded font-semibold ${
                        shiftMode === 'MORNING' ? 'bg-white text-[#0B2545]' : 'text-slate-600'
                      }`}
                    >
                      7:00 AM Shift
                    </button>
                    <button
                      type="button"
                      onClick={() => setShiftMode('REGULAR')}
                      className={`px-2 py-0.5 rounded font-semibold ${
                        shiftMode === 'REGULAR' ? 'bg-white text-[#0B2545]' : 'text-slate-600'
                      }`}
                    >
                      9:45 AM Shift
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(shiftMode === 'MORNING' ? MORNING_PERIODS : REGULAR_PERIODS).map((p) => {
                    const selected = periods.includes(p);
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => togglePeriod(p)}
                        className={`px-2.5 py-1.5 rounded border text-xs font-mono transition-colors ${
                          selected
                            ? 'bg-[#0B2545] border-[#0B2545] text-white'
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {PERIOD_LABELS[p]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddRow(false)}
                  className="px-4 py-2 rounded-md border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || periods.length === 0}
                  className="px-4 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-50 text-white text-xs font-semibold"
                >
                  Save Row
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk CSV / XLSX Import Modal */}
      {showImport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="w-full max-w-2xl bg-white rounded-lg border border-slate-200 shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0B2545]">Bulk Import CSV / XLSX Roster</h3>
              <button onClick={() => setShowImport(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
                <span>Columns: Reg No, Student name, Class Name, Date (DD.MM.YYYY), Periods (pipe-separated), Without %, With %.</span>
                <button
                  onClick={handleDownloadSampleCsv}
                  className="text-[#0B2545] font-semibold hover:underline whitespace-nowrap"
                >
                  Download Sample CSV
                </button>
              </div>

              <input
                type="file"
                accept=".csv,.xlsx"
                onChange={(e) => {
                  setImportFile(e.target.files?.[0] ?? null);
                  setImportResult(null);
                }}
                className="w-full text-sm file:mr-3 file:py-2 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-[#EEF3F9] file:text-[#0B2545] hover:file:bg-slate-200"
              />

              {importResult && (
                <div className="space-y-3 border-t border-slate-200 pt-4">
                  <div className="text-xs flex flex-wrap gap-3">
                    <span className="font-semibold text-emerald-700">
                      Valid rows: {importResult.validCount ?? 0}
                    </span>
                    <span className="font-semibold text-amber-800">
                      Flagged &lt;75%: {importResult.flaggedBelow75 ?? 0}
                    </span>
                    <span className="font-semibold text-red-700">
                      Errors: {importResult.errors.length}
                    </span>
                  </div>

                  {importResult.errors.length > 0 && (
                    <div className="max-h-40 overflow-y-auto border border-red-200 rounded-md divide-y divide-red-100 bg-red-50/60 text-xs">
                      {importResult.errors.map((err, i) => (
                        <div key={i} className="px-3 py-2 text-red-800">
                          <span className="font-mono font-semibold">Row {err.rowNumber}</span>
                          {err.regNo ? ` (${err.regNo})` : ''}: {err.message}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  onClick={() => setShowImport(false)}
                  className="px-4 py-2 rounded-md border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  disabled={!importFile || importing}
                  onClick={() => void handleImportPreview(false)}
                  className="px-4 py-2 rounded-md border border-[#0B2545] text-[#0B2545] disabled:opacity-50 text-xs font-semibold"
                >
                  {importing ? 'Validating...' : 'Validate Preview'}
                </button>
                <button
                  disabled={
                    !importResult ||
                    importResult.errors.length > 0 ||
                    (importResult.validCount ?? 0) === 0 ||
                    importing
                  }
                  onClick={() => void handleImportPreview(true)}
                  className="px-4 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-40 text-white text-xs font-semibold"
                >
                  Commit Valid Rows
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
