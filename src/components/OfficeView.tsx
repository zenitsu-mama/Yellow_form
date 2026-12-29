import { Fragment, useMemo, useState } from 'react';
import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  QrCode,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';
import type { BatchDaySheet, EnrichedBatch, SessionUser } from '../lib/types';
import { formatDateDDMMYYYY } from '../lib/validation';
import { formatDateRange, formatIST } from '../lib/utils';
import { StatusTag } from './StatusTag';

interface OfficeViewProps {
  user: SessionUser;
  batches: EnrichedBatch[];
  onNavigate: (path: string) => void;
  onRefresh: () => void;
}

export function OfficeView({ user, batches, onNavigate, onRefresh }: OfficeViewProps) {
  const [tab, setTab] = useState<'READY' | 'ENTERED' | 'ALL'>('READY');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<{
    batch: EnrichedBatch;
    daySheet?: BatchDaySheet;
  } | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (tab === 'READY') return batches.filter((b) => b.status === 'READY_FOR_OFFICE');
    if (tab === 'ENTERED') return batches.filter((b) => b.status === 'ENTERED_IN_KP');
    return batches;
  }, [batches, tab]);

  const toggleExpand = (batchId: string) => {
    setExpandedIds((prev) => ({ ...prev, [batchId]: !prev[batchId] }));
  };

  const handleDownloadDayXlsx = async (batch: EnrichedBatch, ds: BatchDaySheet) => {
    setError(null);
    setBusyId(`xlsx-${ds.id}`);
    try {
      await downloadAuthenticatedFile(
        `/api/batches/${batch.id}/export-xlsx?date=${encodeURIComponent(ds.claimDate)}`,
        `${batch.batchCode}_${ds.claimDate}_Claim_Sheet.xlsx`
      );
      setNotice(
        `Exported single-date 13-column KP Excel for ${batch.eventName} — ${formatDateDDMMYYYY(ds.claimDate)} (${ds.sheetCode}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Excel export failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadAllZip = async (batch: EnrichedBatch) => {
    setError(null);
    setBusyId(`zip-${batch.id}`);
    try {
      await downloadAuthenticatedFile(
        `/api/batches/${batch.id}/export-all-xlsx-zip`,
        `${batch.batchCode}_Daily_Claim_Sheets.zip`
      );
      setNotice(`Downloaded ZIP of separate daily claim sheets for ${batch.eventName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ZIP export failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadDayPdf = async (batch: EnrichedBatch, ds: BatchDaySheet) => {
    setError(null);
    setBusyId(`pdf-${ds.id}`);
    try {
      await downloadAuthenticatedFile(
        `/api/batches/${batch.id}/export-pdf?type=claim_sheet&date=${encodeURIComponent(ds.claimDate)}`,
        `${batch.batchCode}_${ds.claimDate}_CLAIM_SHEET.pdf`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmMarkKp = async () => {
    if (!confirmTarget) return;
    const { batch, daySheet } = confirmTarget;
    setError(null);
    setBusyId(`kp-${daySheet ? daySheet.id : batch.id}`);
    try {
      if (daySheet) {
        const res = await apiRequest<{ allEntered: boolean; remainingCount: number }>(
          `/api/batches/${batch.id}/day-sheets/${daySheet.id}/mark-kp`,
          {
            method: 'POST',
            body: JSON.stringify({
              comment:
                note ||
                `Daily sheet ${daySheet.sheetCode} (${formatDateDDMMYYYY(daySheet.claimDate)}) entered in KP by ${user.fullName}.`,
            }),
          }
        );
        setNotice(
          res.allEntered
            ? `${daySheet.sheetCode} marked Entered in KP. All daily sheets complete — batch transitioned to Entered in KP.`
            : `${daySheet.sheetCode} (${formatDateDDMMYYYY(daySheet.claimDate)}) marked Entered in KP. ${res.remainingCount} daily sheet(s) remaining.`
        );
      } else {
        await apiRequest(`/api/batches/${batch.id}/transition`, {
          method: 'POST',
          body: JSON.stringify({
            action: 'MARK_KP_ENTERED',
            comment: note || `Entered in KnowledgePro by ${user.fullName}.`,
          }),
        });
        setNotice(
          `${batch.eventName} marked Entered in KP. Digital Student Copies unlocked and notifications logged.`
        );
      }
      setConfirmTarget(null);
      setNote('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update KP status.');
    } finally {
      setBusyId(null);
    }
  };

  const readyCount = batches.filter((b) => b.status === 'READY_FOR_OFFICE').length;
  const enteredCount = batches.filter((b) => b.status === 'ENTERED_IN_KP').length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0B2545]">
          DoC Office Admin Queue
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          One claim sheet per date — expand any batch to export individual 13-column KnowledgePro Excel sheets (.xlsx), daily Claim Sheet PDFs, and mark each day sheet Entered in KP separately.
        </p>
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

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-1 bg-slate-50/70">
          {(
            [
              ['READY', `Ready for KP (${readyCount})`],
              ['ENTERED', `Entered in KP (${enteredCount})`],
              ['ALL', `All Batches (${batches.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === key
                  ? 'bg-white text-[#0B2545] border border-slate-200 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse [&_th:not(:last-child)]:border-r [&_th:not(:last-child)]:border-slate-200 [&_td:not(:last-child)]:border-r [&_td:not(:last-child)]:border-slate-200">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4 whitespace-nowrap">Batch &amp; Event</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Daily Sheets</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Active Rows</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Verified Chain</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filtered.map((b) => {
                const sheets = b.daySheets ?? [];
                const isMultiDay = sheets.length > 1;
                const isExpanded = expandedIds[b.id] ?? tab === 'READY';
                const enteredDays = sheets.filter((s) => Boolean(s.kpEnteredAt)).length;

                return (
                  <Fragment key={b.id}>
                    <tr className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="flex items-start gap-2">
                          <button
                            type="button"
                            onClick={() => toggleExpand(b.id)}
                            aria-label={isExpanded ? 'Collapse daily sheets' : 'Expand daily sheets'}
                            className="mt-0.5 p-0.5 rounded hover:bg-slate-200/70 text-slate-500"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </button>
                          <div>
                            <button
                              onClick={() => onNavigate(`/batches/${b.id}`)}
                              className="font-semibold text-[#0B2545] hover:underline text-left"
                            >
                              {b.eventName}
                            </button>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              <span className="font-mono">{b.batchCode}</span> · {b.clubName} ·{' '}
                              {formatDateRange(b.eventStartDate, b.eventEndDate)}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="font-semibold text-[#0B2545]">{sheets.length}</span>
                        {sheets.length > 0 && (
                          <div className="text-[10px] text-slate-500">
                            {enteredDays}/{sheets.length} in KP
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="font-semibold text-slate-900">{b.metrics.activeRows}</span>
                        {b.metrics.below75Count > 0 && (
                          <div className="text-[10px] text-amber-800 font-semibold">
                            {b.metrics.below75Count} &lt;75%
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-600 whitespace-nowrap">
                        <div>
                          L1: {b.l1PreApprovedBy ? <Check className="inline w-3 h-3 text-emerald-600" /> : '—'}{' '}
                          · L2: {b.l2PreApprovedBy ? <Check className="inline w-3 h-3 text-emerald-600" /> : '—'}{' '}
                          · Post: {b.postVerifiedBy ? <Check className="inline w-3 h-3 text-emerald-600" /> : '—'}
                        </div>
                        {b.kpEnteredAt && (
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            KP: {formatIST(b.kpEnteredAt, false)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusTag status={b.status} short />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {isMultiDay && (
                            <button
                              disabled={busyId === `zip-${b.id}`}
                              onClick={() => void handleDownloadAllZip(b)}
                              title="Download all separate daily Excel claim sheets (.zip)"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-semibold text-emerald-900 whitespace-nowrap"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>.zip</span>
                            </button>
                          )}
                          <button
                            onClick={() => toggleExpand(b.id)}
                            className="px-2.5 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-[#0B2545] whitespace-nowrap"
                          >
                            {isExpanded ? 'Hide Sheets' : `Daily Sheets (${sheets.length})`}
                          </button>
                          <button
                            onClick={() => onNavigate(`/verify/${b.batchCode}`)}
                            title="Verify QR Page"
                            className="p-1.5 rounded border border-slate-200 hover:bg-slate-50 text-slate-600"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-slate-50/75">
                        <td colSpan={6} className="px-6 py-3">
                          {sheets.length === 0 ? (
                            <div className="text-xs text-slate-500 py-2">
                              No daily claim sheets yet (no student entries added).
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <div className="text-[11px] font-semibold text-slate-600">
                                Individual Daily Claim Sheets — Strictly 1 Date per Sheet
                              </div>
                              <div className="divide-y divide-slate-200 border border-slate-200 rounded-md bg-white overflow-hidden">
                                {sheets.map((ds) => (
                                  <div
                                    key={ds.id}
                                    className="px-4 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs"
                                  >
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                      <span className="font-mono font-bold text-[#0B2545]">
                                        {formatDateDDMMYYYY(ds.claimDate)}
                                      </span>
                                      <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                                        {ds.sheetCode}
                                      </span>
                                      {ds.ipmApplicationNo ? (
                                        <span className="font-mono font-semibold text-[11px] px-2 py-0.5 rounded bg-[#FEF9C3] border border-[#EAB308]/40 text-amber-900">
                                          IPM {ds.ipmApplicationNo}
                                        </span>
                                      ) : (
                                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
                                          Missing (legacy)
                                        </span>
                                      )}
                                      <span className="text-slate-600">
                                        {ds.activeRows} active row{ds.activeRows === 1 ? '' : 's'}
                                      </span>
                                      {ds.flaggedCount > 0 && (
                                        <span className="text-amber-800 font-semibold text-[11px]">
                                          {ds.flaggedCount} &lt;75%
                                        </span>
                                      )}
                                      {ds.kpEnteredAt && (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                                          <Check className="w-2.5 h-2.5" />
                                          Entered in KP ({formatIST(ds.kpEnteredAt, false)})
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                      <button
                                        disabled={busyId === `xlsx-${ds.id}` || ds.activeRows === 0}
                                        onClick={() => void handleDownloadDayXlsx(b, ds)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-[11px] font-semibold text-emerald-900 whitespace-nowrap"
                                      >
                                        <Download className="w-3 h-3" />
                                        <FileSpreadsheet className="w-3 h-3" />
                                        <span>.xlsx</span>
                                      </button>
                                      <button
                                        disabled={busyId === `pdf-${ds.id}`}
                                        onClick={() => void handleDownloadDayPdf(b, ds)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-[11px] font-semibold text-slate-700 whitespace-nowrap"
                                      >
                                        <FileText className="w-3 h-3" />
                                        <span>PDF</span>
                                      </button>
                                      {b.status === 'READY_FOR_OFFICE' && !ds.kpEnteredAt && (
                                        <button
                                          disabled={busyId === `kp-${ds.id}`}
                                          onClick={() => {
                                            setConfirmTarget({ batch: b, daySheet: ds });
                                            setNote('');
                                          }}
                                          className="px-2.5 py-1.5 rounded bg-[#0B2545] hover:bg-[#133660] disabled:opacity-50 text-white text-[11px] font-semibold whitespace-nowrap"
                                        >
                                          Mark Day Entered in KP
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 px-4 text-center text-sm text-slate-500">
                    No batches in this tab.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mark Daily Sheet / Batch Entered in KP Modal */}
      {confirmTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="w-full max-w-md bg-white rounded-lg border border-slate-200 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0B2545]">Confirm KP Entry Complete</h3>
              <button onClick={() => setConfirmTarget(null)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              {confirmTarget.daySheet ? (
                <p className="text-xs text-slate-700 leading-relaxed">
                  Mark daily claim sheet{' '}
                  <span className="font-mono font-semibold">{confirmTarget.daySheet.sheetCode}</span>{' '}
                  (<span className="font-mono font-semibold">{formatDateDDMMYYYY(confirmTarget.daySheet.claimDate)}</span>
                  {confirmTarget.daySheet.ipmApplicationNo
                    ? `, IPM ${confirmTarget.daySheet.ipmApplicationNo}`
                    : ''}
                  ) for <span className="font-semibold">{confirmTarget.batch.eventName}</span> as entered into KnowledgePro by{' '}
                  <span className="font-semibold">{user.fullName}</span>. The parent batch transitions to{' '}
                  <span className="font-semibold">Entered in KP</span> automatically once all daily sheets are completed.
                </p>
              ) : (
                <p className="text-xs text-slate-700 leading-relaxed">
                  Mark <span className="font-semibold">{confirmTarget.batch.eventName}</span> as entered into KnowledgePro.
                </p>
              )}
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional KP reference note..."
                className="w-full h-9 px-3 border border-slate-300 rounded-md text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setConfirmTarget(null)}
                  className="px-4 py-2 rounded-md border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  disabled={
                    busyId ===
                    `kp-${confirmTarget.daySheet ? confirmTarget.daySheet.id : confirmTarget.batch.id}`
                  }
                  onClick={() => void handleConfirmMarkKp()}
                  className="px-4 py-2 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                >
                  Confirm KP Entry
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
