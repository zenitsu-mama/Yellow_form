import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Calendar,
  AlertTriangle,
  Archive,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Lock,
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
  DOC_CLASS_CODES,
  MORNING_PERIODS,
  MORNING_SHIFT_LABEL,
  PERIOD_LABELS,
  PERIOD_RANGE_LABELS,
  REGULAR_PERIODS,
  REGULAR_SHIFT_LABEL,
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
  const [className, setClassName] = useState<string>('4BCOMAFA');
  const [periods, setPeriods] = useState<string[]>(['Period9_45AM', 'Period10_45AM']);
  const [withoutPct, setWithoutPct] = useState('82.0');
  const [withPct, setWithPct] = useState('84.5');

  // Event Lead claim sheet date editing
  const [editingDate, setEditingDate] = useState(false);
  const [editDateValue, setEditDateValue] = useState('');
  const [savingDate, setSavingDate] = useState(false);

  // Import modal
  const [showImport, setShowImport] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importResult, setImportResult] = useState<ImportPreviewResult | null>(null);
  const [importing, setImporting] = useState(false);

  // Per-day IPM drafts, admin/HoD override state, active date tab & Late Override
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [dayIpmDrafts, setDayIpmDrafts] = useState<Record<string, string>>({});
  const [replacingSheetId, setReplacingSheetId] = useState<string | null>(null);
  const [replaceReason, setReplaceReason] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const syncDayDrafts = (b: EnrichedBatch) => {
    const nextDrafts: Record<string, string> = {};
    for (const ds of b.daySheets ?? []) {
      nextDrafts[ds.id] = ds.ipmApplicationNo ?? '';
    }
    setDayIpmDrafts(nextDrafts);
  };

  const loadBatch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ batch: EnrichedBatch }>(`/api/batches/${batchId}`);
      setBatch(res.batch);
      syncDayDrafts(res.batch);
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

  const countdown = useMemo(() => {
    void tick;
    return batch ? formatCountdown(batch.postDeadlineAt) : null;
  }, [batch, tick]);

  const isOwnClubLead = Boolean(
    batch && user.role === 'CLUB_LEAD' && user.clubId === batch.clubId
  );

  const isLeadOwner = isOwnClubLead;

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

  const getInvitePath = () => {
    if (!batch) return '/dashboard';
    const base = `/join/${batch.inviteToken}`;
    if (dateSheets.length > 1 && activeSheet?.sheetCode) {
      return `${base}?sheet=${encodeURIComponent(activeSheet.sheetCode)}`;
    }
    return base;
  };

  const handleCopyInvite = async () => {
    if (!batch) return;
    const url = `${window.location.origin}${getInvitePath()}`;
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

  const handleSaveClaimDate = async () => {
    if (!batch || !activeSheet || !editDateValue) return;
    setError(null);
    setNotice(null);
    setSavingDate(true);
    try {
      const res = await apiRequest<{
        changed: boolean;
        oldDate: string;
        newDate: string;
        sheetCode: string;
        batch: EnrichedBatch;
      }>(`/api/batches/${batch.id}/claim-date`, {
        method: 'PATCH',
        body: JSON.stringify({
          claimDate: editDateValue,
          sheetId: activeSheet.id !== activeSheet.claimDate ? activeSheet.id : undefined,
          sheetCode: activeSheet.sheetCode,
        }),
      });
      setBatch(res.batch);
      syncDayDrafts(res.batch);
      setSelectedDate(res.newDate);
      setEditingDate(false);
      setNotice(
        res.changed
          ? `Claim sheet date updated from ${formatDateDDMMYYYY(res.oldDate)} to ${formatDateDDMMYYYY(res.newDate)}.`
          : 'Claim sheet date unchanged.'
      );
      onBatchUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update claim sheet date.');
    } finally {
      setSavingDate(false);
    }
  };

  const handleAddRow = async (e: FormEvent) => {
    e.preventDefault();
    if (!batch) return;
    const lockedDate = activeSheet?.claimDate ?? batch.eventStartDate;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ batch: EnrichedBatch }>(`/api/batches/${batch.id}/entries`, {
        method: 'POST',
        body: JSON.stringify({
          regNo,
          studentName,
          className,
          claimDate: lockedDate,
          periods,
          attendanceWithoutClaims: Number(withoutPct),
          attendanceWithClaims: Number(withPct),
        }),
      });
      setBatch(res.batch);
      syncDayDrafts(res.batch);
      setSelectedDate(lockedDate);
      setRegNo('');
      setStudentName('');
      setShowAddRow(false);
      setNotice(
        batch.status === 'PRE_APPROVED'
          ? 'Added post-event row — tagged ADDED_POST_EVENT and will require Associate HoD delta approval.'
          : 'Roster row added to the claim sheet.'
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
    const d1 = formatDateDDMMYYYY(activeSheet?.claimDate ?? batch.eventStartDate);
    const csv = [
      'Reg No,Student name,Class Name,Date,Periods,Current Percentage (without Claims),Attendance with Claims',
      `2419001,Karan Mehta,4BCOMAFA,${d1},Period9_45AM|Period10_45AM|Period11_45AM,84.50,87.10`,
      `2419002,Meghna Nair,4BCOMH,${d1},Period7AM|Period8AM|Period12PM,72.00,76.30`,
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

  const handleSaveDayIpm = async (
    sheetId: string,
    sheetCode: string,
    options?: { reason?: string }
  ) => {
    if (!batch) return;
    setError(null);
    setNotice(null);
    setBusyAction(`ipm-${sheetId}`);
    try {
      const value = (dayIpmDrafts[sheetId] ?? '').trim();
      const res = await apiRequest<{ batch: EnrichedBatch }>(
        `/api/batches/${batch.id}/day-sheets/${sheetId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            ipmApplicationNo: value === '' ? null : value,
            ...(options?.reason ? { reason: options.reason } : {}),
          }),
        }
      );
      setBatch(res.batch);
      syncDayDrafts(res.batch);
      setReplacingSheetId(null);
      setReplaceReason('');
      setNotice(
        value
          ? `Saved Yellow Form App No. ${value} for daily sheet ${sheetCode}.`
          : `Cleared Yellow Form App No. for daily sheet ${sheetCode}.`
      );
      onBatchUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid Yellow Form Application No.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleMarkDayKpEntered = async (sheetId: string, sheetCode: string, claimDateStr: string) => {
    if (!batch) return;
    setError(null);
    setNotice(null);
    setBusyAction(`kp-${sheetId}`);
    try {
      const res = await apiRequest<{
        sheetCode: string;
        allEntered: boolean;
        remainingCount: number;
        batch: EnrichedBatch;
      }>(`/api/batches/${batch.id}/day-sheets/${sheetId}/mark-kp`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setBatch(res.batch);
      syncDayDrafts(res.batch);
      setNotice(
        res.allEntered
          ? `Marked ${sheetCode} (${formatDateDDMMYYYY(claimDateStr)}) entered in KP. All daily sheets complete — batch transitioned to Entered in KP.`
          : `Marked ${sheetCode} (${formatDateDDMMYYYY(claimDateStr)}) entered in KP. ${res.remainingCount} daily sheet(s) remaining.`
      );
      onBatchUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark daily sheet entered in KP.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadDayXlsx = async (targetDate: string) => {
    if (!batch) return;
    setError(null);
    setBusyAction(`xlsx-${targetDate}`);
    try {
      await downloadAuthenticatedFile(
        `/api/batches/${batch.id}/export-xlsx?date=${encodeURIComponent(targetDate)}`,
        `${batch.batchCode}_${targetDate}_Claim_Sheet.xlsx`
      );
      setNotice(`Exported single-date Excel claim sheet for ${formatDateDDMMYYYY(targetDate)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download Excel sheet.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadAllZip = async () => {
    if (!batch) return;
    setError(null);
    setBusyAction('zip-all');
    try {
      await downloadAuthenticatedFile(
        `/api/batches/${batch.id}/export-all-xlsx-zip`,
        `${batch.batchCode}_Daily_Claim_Sheets.zip`
      );
      setNotice('Downloaded ZIP containing separate single-date Excel claim sheets.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download ZIP archive.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPdf = async (
    type: 'gate_pass' | 'claim_sheet' | 'pre_approval' | 'office_cover' | 'student_copy',
    targetDate?: string
  ) => {
    if (!batch) return;
    const effectiveDate = targetDate ?? selectedDate ?? batch.eventStartDate;
    setError(null);
    setBusyAction(`pdf-${type}-${effectiveDate}`);
    try {
      await downloadAuthenticatedFile(
        `/api/batches/${batch.id}/export-pdf?type=${type}&date=${encodeURIComponent(effectiveDate)}`,
        `${batch.batchCode}_${effectiveDate}_${type.toUpperCase()}.pdf`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download PDF.');
    } finally {
      setBusyAction(null);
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

  const activeSheet =
    dateSheets.find((s) => s.claimDate === selectedDate) ?? dateSheets[0] ?? null;
  const activeSheetEntries = activeSheet
    ? (batch.entries ?? []).filter((e) => e.claimDate === activeSheet.claimDate)
    : [];
  const canExportXlsx = user.role === 'DOC_OFFICE_ADMIN';
  const canExportClaimPdf =
    user.role === 'DOC_OFFICE_ADMIN' ||
    user.role === 'ASSOCIATE_HOD' ||
    user.role === 'FACULTY_COORDINATOR';
  const isOverrideRole = user.role === 'DOC_OFFICE_ADMIN';
  const missingIpmSheets = dateSheets.filter((s) => !s.ipmApplicationNo);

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
              <span>{formatDateRange(batch.eventStartDate, batch.eventEndDate)}</span>
              {dateSheets.some((s) => s.ipmApplicationNo) ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex flex-wrap items-center gap-1">
                    {dateSheets.map((s) =>
                      s.ipmApplicationNo ? (
                        <span
                          key={s.claimDate}
                          className="font-mono font-semibold text-amber-900 bg-[#FEF9C3] border border-[#EAB308]/40 px-1.5 py-0.5 rounded"
                        >
                          {dateSheets.length > 1 ? `${formatDateDDMMYYYY(s.claimDate)}: ` : 'IPM '}
                          {s.ipmApplicationNo}
                        </span>
                      ) : (
                        <span
                          key={s.claimDate}
                          className="font-sans font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded"
                        >
                          {formatDateDDMMYYYY(s.claimDate)}: Missing
                        </span>
                      )
                    )}
                  </span>
                </>
              ) : batch.ipmApplicationNo ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-amber-900 bg-[#FEF9C3] px-1.5 py-0.5 rounded">
                    IPM {batch.ipmApplicationNo}
                  </span>
                </>
              ) : null}
            </div>
            <p className="mt-2.5 text-sm text-slate-700 max-w-3xl">{batch.purpose}</p>
            {(batch.preApprovalHash || batch.finalApprovalHash) && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {batch.preApprovalHash && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-[11px] font-semibold text-emerald-800">
                    <Lock className="w-3 h-3" />
                    <span>Pre-Approval Verified</span>
                  </span>
                )}
                {batch.finalApprovalHash && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border border-slate-200 bg-slate-100 text-[11px] font-semibold text-[#0B2545]">
                    <Lock className="w-3 h-3" />
                    <span>Final Approval Sealed</span>
                  </span>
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
                  onClick={() => void handleDownloadPdf('gate_pass', activeSheet?.claimDate)}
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

            {canExportXlsx && dateSheets.length > 1 && (
              <button
                disabled={busyAction === 'zip-all'}
                onClick={() => void handleDownloadAllZip()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-xs font-semibold text-emerald-900 whitespace-nowrap"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>All Daily Sheets (.zip)</span>
              </button>
            )}

            {batch.status === 'ENTERED_IN_KP' && (
              <button
                onClick={() => void handleDownloadPdf('student_copy', activeSheet?.claimDate)}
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
            <div className="grid lg:grid-cols-12 gap-4 items-center pt-2 border-t border-[#EAB308]/30">
              <div className="lg:col-span-5 space-y-1.5">
                <div className="text-xs font-semibold text-[#0B2545]">
                  Assigned Yellow Form Application No(s). (Locked from Batch Creation)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {dateSheets.map((ds) =>
                    ds.ipmApplicationNo ? (
                      <span
                        key={ds.claimDate}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-white border border-slate-300 font-mono text-xs font-semibold text-[#0B2545]"
                      >
                        <Lock className="w-3 h-3 text-slate-500" />
                        <span>{formatDateDDMMYYYY(ds.claimDate)}:</span>
                        <span>{ds.ipmApplicationNo}</span>
                      </span>
                    ) : (
                      <span
                        key={ds.claimDate}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-50 border border-amber-300 text-xs font-semibold text-amber-900"
                      >
                        <AlertTriangle className="w-3 h-3" />
                        <span>{formatDateDDMMYYYY(ds.claimDate)}: Legacy draft — missing App No.</span>
                      </span>
                    )
                  )}
                </div>
                {missingIpmSheets.length > 0 && (
                  <p className="text-[11px] text-amber-900 font-medium">
                    Fill the missing legacy number(s) inside the Daily Claim Sheet tab below before submitting.
                  </p>
                )}
              </div>
              <div className="lg:col-span-4 text-xs text-slate-700">
                Toggle any absent volunteer below as <span className="font-semibold">No-Show</span>. Removals clear through your Faculty Coordinator; newly added students or periods automatically flag for Associate HoD delta review.
              </div>
              <div className="lg:col-span-3 flex lg:justify-end">
                <button
                  disabled={submitting || missingIpmSheets.length > 0}
                  onClick={() => void handleTransition('SUBMIT_POST')}
                  className="w-full lg:w-auto px-4 py-2.5 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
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
        <div
          className={`bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center gap-3 ${
            isOwnClubLead ? 'justify-between' : 'justify-end'
          }`}
        >
          {isOwnClubLead && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => void handleCopyInvite()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] text-white text-xs font-semibold whitespace-nowrap"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>
                  {copiedLink
                    ? 'Invite Link Copied'
                    : dateSheets.length > 1 && activeSheet
                    ? `Copy Invite Link (${activeSheet.sheetCode.split('-').pop()})`
                    : 'Copy Invite Link'}
                </span>
              </button>
              <button
                onClick={() => onNavigate(getInvitePath())}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>
                  {dateSheets.length > 1 && activeSheet
                    ? `Open Invite (${activeSheet.sheetCode.split('-').pop()})`
                    : 'Open Invite Link'}
                </span>
              </button>
              <button
                onClick={() => void handleToggleInvite()}
                className="px-3 py-2 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                Link: {batch.inviteOpen ? 'Open (Click to close)' : 'Closed (Click to open)'}
              </button>
            </div>
          )}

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

      {/* Individual Daily Claim Sheet Tabs (Strictly 1 Date per Sheet — NO Combined View) */}
      <div className="space-y-3">
        {dateSheets.length > 1 && (
          <div className="px-4 py-2.5 rounded-lg bg-[#EEF3F9] border border-[#0B2545]/15 text-xs text-[#0B2545] font-medium">
            Multi-day event — split into <span className="font-bold">{dateSheets.length}</span> individual daily claim sheets (1 date per sheet, each submitted separately).
          </div>
        )}

        {dateSheets.length > 0 && (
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
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                      ds.ipmApplicationNo
                        ? isSelected
                          ? 'bg-[#EAB308] text-[#0B2545]'
                          : 'bg-[#FEF9C3] text-amber-900 border border-[#EAB308]/40'
                        : isSelected
                        ? 'bg-amber-300 text-[#0B2545]'
                        : 'bg-amber-50 text-amber-800 border border-amber-300'
                    }`}
                  >
                    {ds.ipmApplicationNo ?? 'Missing'}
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
                  {ds.kpEnteredAt && (
                    <span
                      className={`inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                        isSelected
                          ? 'bg-emerald-500 text-white'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      <Check className="w-2.5 h-2.5" />
                      KP
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Active Single-Date Claim Sheet Card */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {activeSheet ? (
            <div className="p-4 border-b border-slate-200 bg-slate-50/70 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span className="inline-flex flex-wrap items-center gap-2 text-sm font-bold text-[#0B2545]">
                    <span>
                      Claim Sheet Date:{' '}
                      <span className="font-mono">{formatDateDDMMYYYY(activeSheet.claimDate)}</span>
                    </span>
                    {isOwnClubLead && isPreStage && !editingDate && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditDateValue(activeSheet.claimDate);
                          setEditingDate(true);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-[#0B2545]"
                      >
                        <Calendar className="w-3 h-3" />
                        <span>Edit Date</span>
                      </button>
                    )}
                    {isOwnClubLead && isPreStage && editingDate && (
                      <span className="inline-flex items-center gap-1.5">
                        <input
                          type="date"
                          value={editDateValue}
                          onChange={(e) => setEditDateValue(e.target.value)}
                          className="h-7 px-2 rounded border border-slate-300 bg-white font-mono text-xs font-normal"
                        />
                        <button
                          type="button"
                          disabled={savingDate || !editDateValue}
                          onClick={() => void handleSaveClaimDate()}
                          className="h-7 px-2.5 rounded bg-[#0B2545] hover:bg-[#133660] disabled:opacity-50 text-white text-[11px] font-semibold"
                        >
                          {savingDate ? 'Saving...' : 'Save'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDate(false)}
                          className="h-7 px-2 rounded border border-slate-300 bg-white text-[11px] font-semibold text-slate-600"
                        >
                          Cancel
                        </button>
                      </span>
                    )}
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="font-mono font-semibold text-slate-700">
                    Sheet Code: {activeSheet.sheetCode}
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="text-slate-700">
                    Entries: <strong className="font-mono">{activeSheet.activeRows}</strong>
                  </span>
                  <span className="text-slate-300">|</span>
                  <span
                    className={
                      activeSheet.flaggedCount > 0 ? 'font-semibold text-amber-800' : 'text-slate-600'
                    }
                  >
                    Flagged &lt;75%: <strong className="font-mono">{activeSheet.flaggedCount}</strong>
                  </span>
                  {activeSheet.kpEnteredAt && (
                    <>
                      <span className="text-slate-300">|</span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-semibold">
                        <Check className="w-3 h-3" />
                        Entered in KP ({formatIST(activeSheet.kpEnteredAt, false)})
                      </span>
                    </>
                  )}
                </div>

                {/* Per-Day Exports & KP Action */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canExportXlsx && (
                    <button
                      type="button"
                      disabled={busyAction === `xlsx-${activeSheet.claimDate}`}
                      onClick={() => void handleDownloadDayXlsx(activeSheet.claimDate)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-xs font-semibold text-emerald-900 whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>Download Excel (.xlsx)</span>
                    </button>
                  )}
                  {canExportClaimPdf && (
                    <button
                      type="button"
                      disabled={busyAction === `pdf-claim_sheet-${activeSheet.claimDate}`}
                      onClick={() => void handleDownloadPdf('claim_sheet', activeSheet.claimDate)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-[#0B2545] whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Claim Sheet PDF</span>
                    </button>
                  )}
                  {canExportXlsx &&
                    batch.status === 'READY_FOR_OFFICE' &&
                    !activeSheet.kpEnteredAt &&
                    activeSheet.id !== activeSheet.claimDate && (
                      <button
                        type="button"
                        disabled={busyAction === `kp-${activeSheet.id}`}
                        onClick={() =>
                          void handleMarkDayKpEntered(
                            activeSheet.id,
                            activeSheet.sheetCode,
                            activeSheet.claimDate
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0B2545] hover:bg-[#133660] disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Mark Day Entered in KP</span>
                      </button>
                    )}
                </div>
              </div>

              {/* Per-Day Yellow Form Application No. — Edit/Lock Rules */}
              <div className="pt-2 border-t border-slate-200/80 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                    Yellow Form App No. ({formatDateDDMMYYYY(activeSheet.claimDate)}):
                  </label>

                  {activeSheet.id !== activeSheet.claimDate &&
                  activeSheet.ipmApplicationNo === null &&
                  isLeadOwner ? (
                    <div className="flex flex-wrap items-center gap-2 bg-amber-50 border border-amber-300 rounded-md px-2.5 py-1.5">
                      <span className="text-[11px] font-semibold text-amber-900">
                        Legacy draft — enter 7-digit Yellow Form App No.
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={7}
                        value={dayIpmDrafts[activeSheet.id] ?? ''}
                        onChange={(e) =>
                          setDayIpmDrafts((prev) => ({
                            ...prev,
                            [activeSheet.id]: e.target.value.replace(/\D/g, '').slice(0, 7),
                          }))
                        }
                        placeholder="7 digits (e.g. 2604801)"
                        className="h-7 w-40 px-2 rounded border border-amber-400 bg-white font-mono text-xs tracking-wider"
                      />
                      <button
                        type="button"
                        disabled={
                          busyAction === `ipm-${activeSheet.id}` ||
                          (dayIpmDrafts[activeSheet.id] ?? '').length !== 7
                        }
                        onClick={() => void handleSaveDayIpm(activeSheet.id, activeSheet.sheetCode)}
                        className="h-7 px-2.5 rounded bg-[#0B2545] hover:bg-[#133660] disabled:opacity-50 text-[11px] font-semibold text-white"
                      >
                        Save App No.
                      </button>
                    </div>
                  ) : activeSheet.id !== activeSheet.claimDate && isPreStage && isLeadOwner ? (
                    <>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={7}
                        value={dayIpmDrafts[activeSheet.id] ?? ''}
                        onChange={(e) =>
                          setDayIpmDrafts((prev) => ({
                            ...prev,
                            [activeSheet.id]: e.target.value.replace(/\D/g, '').slice(0, 7),
                          }))
                        }
                        placeholder="7 digits (e.g. 2604792)"
                        className="h-8 w-40 px-2.5 rounded-md border border-slate-300 bg-white font-mono text-xs tracking-wider"
                      />
                      <button
                        type="button"
                        disabled={busyAction === `ipm-${activeSheet.id}`}
                        onClick={() => void handleSaveDayIpm(activeSheet.id, activeSheet.sheetCode)}
                        className="h-8 px-3 rounded-md border border-[#0B2545]/30 bg-white hover:bg-slate-100 disabled:opacity-50 text-xs font-semibold text-[#0B2545]"
                      >
                        Update App No.
                      </button>
                    </>
                  ) : (
                    <div className="inline-flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold px-2.5 py-1 rounded bg-[#FEF9C3] border border-[#EAB308]/40 text-amber-900">
                        <Lock className="w-3 h-3" />
                        <span>{activeSheet.ipmApplicationNo ?? 'Missing (legacy)'}</span>
                      </span>
                      <span className="text-[11px] text-slate-500">Locked after submission</span>
                      {activeSheet.id !== activeSheet.claimDate &&
                        activeSheet.ipmApplicationNo !== null &&
                        isOverrideRole &&
                        replacingSheetId !== activeSheet.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setReplacingSheetId(activeSheet.id);
                              setReplaceReason('');
                              setDayIpmDrafts((prev) => ({
                                ...prev,
                                [activeSheet.id]: activeSheet.ipmApplicationNo ?? '',
                              }));
                            }}
                            className="px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-[#0B2545]"
                          >
                            Replace (Office Admin)
                          </button>
                        )}
                    </div>
                  )}

                  <span className="text-[11px] text-slate-500 ml-auto">
                    {activeSheet.removedCount > 0 && `${activeSheet.removedCount} removed · `}
                    {activeSheet.addedCount > 0 && `${activeSheet.addedCount} added post-event`}
                  </span>
                </div>

                {/* Inline Admin / Associate HoD Override Form with Mandatory Reason */}
                {replacingSheetId === activeSheet.id && isOverrideRole && (
                  <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-md bg-slate-100 border border-slate-300 text-xs">
                    <span className="font-semibold text-[#0B2545]">Replace Locked App No.:</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={7}
                      value={dayIpmDrafts[activeSheet.id] ?? ''}
                      onChange={(e) =>
                        setDayIpmDrafts((prev) => ({
                          ...prev,
                          [activeSheet.id]: e.target.value.replace(/\D/g, '').slice(0, 7),
                        }))
                      }
                      placeholder="New 7-digit no."
                      className="h-8 w-36 px-2.5 rounded border border-slate-300 bg-white font-mono text-xs tracking-wider"
                    />
                    <input
                      type="text"
                      value={replaceReason}
                      onChange={(e) => setReplaceReason(e.target.value)}
                      placeholder="Mandatory reason for audit log..."
                      className="h-8 flex-1 min-w-[200px] px-2.5 rounded border border-slate-300 bg-white text-xs"
                    />
                    <button
                      type="button"
                      disabled={
                        busyAction === `ipm-${activeSheet.id}` ||
                        (dayIpmDrafts[activeSheet.id] ?? '').length !== 7 ||
                        replaceReason.trim().length < 3
                      }
                      onClick={() =>
                        void handleSaveDayIpm(activeSheet.id, activeSheet.sheetCode, {
                          reason: replaceReason.trim(),
                        })
                      }
                      className="h-8 px-3 rounded bg-[#0B2545] hover:bg-[#133660] disabled:opacity-50 text-white text-[11px] font-semibold"
                    >
                      Confirm Replacement
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReplacingSheetId(null);
                        setReplaceReason('');
                      }}
                      className="h-8 px-2.5 rounded border border-slate-300 bg-white text-[11px] font-semibold text-slate-600"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0B2545]">Daily Claim Sheet Entries</h2>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse [&_th:not(:last-child)]:border-r [&_th:not(:last-child)]:border-slate-200 [&_td:not(:last-child)]:border-r [&_td:not(:last-child)]:border-slate-200">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4 whitespace-nowrap">Reg No</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Student &amp; Class</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Date</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Periods</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Without Claims (%)</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">With Claims (%)</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">State</th>
                  {canEditRows && <th className="py-2.5 px-4 whitespace-nowrap text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {activeSheetEntries.map((entry) => {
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
                          {entry.className}
                        </div>
                        {entry.submittedByEmail && (
                          <div
                            title={`Entered by ${entry.submittedByEmail}`}
                            className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[240px]"
                          >
                            Entered by <span className="font-mono">{entry.submittedByEmail}</span>
                          </div>
                        )}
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
                {activeSheetEntries.length === 0 && (
                  <tr>
                    <td
                      colSpan={canEditRows ? 8 : 7}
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
                    Claim Date (Locked to Sheet)
                  </label>
                  <div className="w-full h-9 px-3 border border-slate-200 bg-slate-100 rounded-md font-mono text-sm text-[#0B2545] flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>{formatDateDDMMYYYY(activeSheet?.claimDate ?? batch.eventStartDate)}</span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Without Claims (%)
                    </label>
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
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      With Claims (%)
                    </label>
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
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <label className="text-xs font-semibold text-slate-700">
                    Missed Periods ({periods.length} / 6 max)
                  </label>
                  <div className="flex p-0.5 bg-slate-100 rounded text-[11px]">
                    <button
                      type="button"
                      onClick={() => setShiftMode('MORNING')}
                      className={`px-2 py-0.5 rounded font-semibold whitespace-nowrap ${
                        shiftMode === 'MORNING' ? 'bg-white text-[#0B2545]' : 'text-slate-600'
                      }`}
                    >
                      {MORNING_SHIFT_LABEL}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShiftMode('REGULAR')}
                      className={`px-2 py-0.5 rounded font-semibold whitespace-nowrap ${
                        shiftMode === 'REGULAR' ? 'bg-white text-[#0B2545]' : 'text-slate-600'
                      }`}
                    >
                      {REGULAR_SHIFT_LABEL}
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
                        title={PERIOD_RANGE_LABELS[p] ?? p}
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
                <span>Accepts CSV or 13-column DoC Excel Format (.xlsx). Dates: DD.MM.YYYY, DD/MM/YY, or YYYY-MM-DD.</span>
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
