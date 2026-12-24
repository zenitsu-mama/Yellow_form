import { useMemo, useState } from 'react';
import { Check, Download, FileSpreadsheet, FileText, QrCode, X } from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';
import type { EnrichedBatch, SessionUser } from '../lib/types';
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
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmBatch, setConfirmBatch] = useState<EnrichedBatch | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (tab === 'READY') return batches.filter((b) => b.status === 'READY_FOR_OFFICE');
    if (tab === 'ENTERED') return batches.filter((b) => b.status === 'ENTERED_IN_KP');
    return batches;
  }, [batches, tab]);

  const handleDownloadXlsx = async (batch: EnrichedBatch) => {
    setError(null);
    setBusyId(`xlsx-${batch.id}`);
    try {
      await downloadAuthenticatedFile(
        `/api/batches/${batch.id}/export-xlsx`,
        `${batch.eventName}_${batch.ipmApplicationNo ?? batch.batchCode}.xlsx`
      );
      setNotice(`Exported 13-column KP Excel for ${batch.eventName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Excel export failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadPdf = async (batch: EnrichedBatch) => {
    setError(null);
    setBusyId(`pdf-${batch.id}`);
    try {
      await downloadAuthenticatedFile(
        `/api/batches/${batch.id}/export-pdf?type=office_cover`,
        `${batch.batchCode}_office_cover.pdf`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkKpEntered = async () => {
    if (!confirmBatch) return;
    setError(null);
    setBusyId(`kp-${confirmBatch.id}`);
    try {
      await apiRequest(`/api/batches/${confirmBatch.id}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'MARK_KP_ENTERED',
          comment: note || `Entered in KnowledgePro by ${user.fullName}.`,
        }),
      });
      setNotice(
        `${confirmBatch.eventName} marked Entered in KP. Digital Student Copies unlocked and notifications logged.`
      );
      setConfirmBatch(null);
      setNote('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update status.');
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
          Pull verified batches directly from the server, export the exact 13-column KnowledgePro template (.xlsx), and stamp batches Entered in KP to issue Digital Student Copies.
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
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4 whitespace-nowrap">IPM App No.</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Batch &amp; Event</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Rows</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Verified Chain</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-mono tabular-nums font-bold text-[#0B2545] whitespace-nowrap">
                    {b.ipmApplicationNo ?? <span className="text-slate-400 font-normal">—</span>}
                  </td>
                  <td className="py-3 px-4">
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
                      <button
                        disabled={busyId === `xlsx-${b.id}`}
                        onClick={() => void handleDownloadXlsx(b)}
                        title="Download Exact 13-Column KP Excel"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-semibold text-emerald-900 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>.xlsx</span>
                      </button>
                      <button
                        disabled={busyId === `pdf-${b.id}`}
                        onClick={() => void handleDownloadPdf(b)}
                        title="Download Audit Cover PDF"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                      <button
                        onClick={() => onNavigate(`/verify/${b.batchCode}`)}
                        title="Verify QR Page"
                        className="p-1.5 rounded border border-slate-200 hover:bg-slate-50 text-slate-600"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                      </button>
                      {b.status === 'READY_FOR_OFFICE' && (
                        <button
                          onClick={() => {
                            setConfirmBatch(b);
                            setNote('');
                          }}
                          className="px-2.5 py-1.5 rounded bg-[#0B2545] hover:bg-[#133660] text-white text-[11px] font-semibold whitespace-nowrap"
                        >
                          Mark Entered in KP
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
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

      {/* Mark Entered in KP Modal */}
      {confirmBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="w-full max-w-md bg-white rounded-lg border border-slate-200 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0B2545]">Confirm KP Entry Complete</h3>
              <button onClick={() => setConfirmBatch(null)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-700 leading-relaxed">
                Mark <span className="font-semibold">{confirmBatch.eventName}</span> (IPM{' '}
                <span className="font-mono font-semibold">{confirmBatch.ipmApplicationNo ?? '—'}</span>) as entered into KnowledgePro by{' '}
                <span className="font-semibold">{user.fullName}</span>. This locks the batch and unlocks Digital Student Copy PDFs for all approved students.
              </p>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional KP reference note..."
                className="w-full h-9 px-3 border border-slate-300 rounded-md text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setConfirmBatch(null)}
                  className="px-4 py-2 rounded-md border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  disabled={busyId === `kp-${confirmBatch.id}`}
                  onClick={() => void handleMarkKpEntered()}
                  className="px-4 py-2 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                >
                  Confirm &amp; Issue Student Copies
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
