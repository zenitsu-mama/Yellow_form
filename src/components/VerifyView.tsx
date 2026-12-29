import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { ArrowLeft, Search, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { PublicVerifyResponse } from '../lib/types';
import { formatDateDDMMYYYY } from '../lib/validation';
import { formatDateRange, formatIST } from '../lib/utils';
import { StatusTag } from './StatusTag';

interface VerifyViewProps {
  batchCode: string;
  onBack: () => void;
}

export function VerifyView({ batchCode, onBack }: VerifyViewProps) {
  const [data, setData] = useState<PublicVerifyResponse | null>(null);
  const [qrUrl, setQrUrl] = useState<string>('');
  const [search, setSearch] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    apiRequest<PublicVerifyResponse>(`/api/public/verify/${encodeURIComponent(batchCode)}`)
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Verification failed.'))
      .finally(() => setLoading(false));

    const verifyHref = `${window.location.origin}/verify/${batchCode}`;
    QRCode.toDataURL(verifyHref, { width: 160, margin: 1, color: { dark: '#0B2545', light: '#FFFFFF' } })
      .then(setQrUrl)
      .catch(() => {});
  }, [batchCode]);

  const dateTabs = useMemo(() => {
    if (!data) return [];
    const activeAll = data.entries.filter(
      (e) => e.entryStatus !== 'REMOVED_BY_APPROVER' && e.entryStatus !== 'REMOVED_POST_EVENT'
    );
    if (data.daySheets && data.daySheets.length > 0) {
      return [...data.daySheets]
        .sort((a, b) => a.claimDate.localeCompare(b.claimDate))
        .map((s) => ({
          claimDate: s.claimDate,
          sheetCode: s.sheetCode,
          ipmApplicationNo: s.ipmApplicationNo,
          count: activeAll.filter((e) => e.claimDate === s.claimDate).length,
        }));
    }
    const dates = Array.from(new Set(activeAll.map((e) => e.claimDate))).sort();
    return dates.map((d, idx) => ({
      claimDate: d,
      sheetCode: `${data.batchCode}-D${idx + 1}`,
      ipmApplicationNo: null,
      count: activeAll.filter((e) => e.claimDate === d).length,
    }));
  }, [data]);

  useEffect(() => {
    if (dateTabs.length === 0) return;
    setSelectedDate((prev) =>
      prev && dateTabs.some((t) => t.claimDate === prev) ? prev : dateTabs[0].claimDate
    );
  }, [dateTabs]);

  const activeTab = dateTabs.find((t) => t.claimDate === selectedDate) ?? dateTabs[0] ?? null;

  const activeEntries = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.entries.filter((e) => {
      if (e.entryStatus === 'REMOVED_BY_APPROVER' || e.entryStatus === 'REMOVED_POST_EVENT') {
        return false;
      }
      if (activeTab && e.claimDate !== activeTab.claimDate) {
        return false;
      }
      if (!q) return true;
      return (
        e.regNo.toLowerCase().includes(q) ||
        e.studentName.toLowerCase().includes(q) ||
        e.className.toLowerCase().includes(q)
      );
    });
  }, [data, search, activeTab]);

  const isValidExemption =
    data &&
    (data.status === 'PRE_APPROVED' ||
      data.status === 'PENDING_L1_POST' ||
      data.status === 'PENDING_L2_DELTA' ||
      data.status === 'READY_FOR_OFFICE' ||
      data.status === 'ENTERED_IN_KP');

  return (
    <div className="min-h-screen bg-[#F7F8FA] py-6 px-4">
      <div className="max-w-4xl mx-auto space-y-5">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B2545] hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Portal</span>
        </button>

        {loading && (
          <div className="bg-white border border-slate-200 rounded-lg p-8 text-sm text-slate-500">
            Verifying live record...
          </div>
        )}

        {!loading && error && (
          <div className="bg-white border border-red-200 rounded-lg p-8 text-sm text-red-800">
            {error}
          </div>
        )}

        {data && (
          <>
            {/* Verification Status Banner */}
            <div
              className={`rounded-lg p-6 border ${
                isValidExemption
                  ? 'bg-[#0B2545] text-white border-[#0B2545]'
                  : 'bg-red-50 text-red-900 border-red-200'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FEF08A]">
                    <ShieldCheck className="w-4 h-4" />
                    <span>
                      {isValidExemption
                        ? 'VERIFIED LIVE — VALID FOR CLASS EXEMPTION'
                        : 'NOT YET APPROVED / REVOKED'}
                    </span>
                  </div>
                  <h1 className="text-2xl font-bold tracking-tight">{data.eventName}</h1>
                  <div className="text-xs opacity-90 flex flex-wrap items-center gap-x-2">
                    <span className="font-mono font-semibold">{data.batchCode}</span>
                    <span>·</span>
                    <span>{data.clubName}</span>
                    <span>·</span>
                    <span>{formatDateRange(data.eventStartDate, data.eventEndDate)}</span>
                  </div>
                  <div className="pt-1 flex flex-wrap items-center gap-2">
                    <StatusTag status={data.status} />
                    {dateTabs.some((t) => t.ipmApplicationNo) ? (
                      dateTabs.map((t) =>
                        t.ipmApplicationNo ? (
                          <span
                            key={t.claimDate}
                            className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-[#EAB308] text-[#0B2545]"
                          >
                            {dateTabs.length > 1 ? `${formatDateDDMMYYYY(t.claimDate)}: ` : 'IPM App No. '}
                            {t.ipmApplicationNo}
                          </span>
                        ) : null
                      )
                    ) : data.ipmApplicationNo ? (
                      <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-[#EAB308] text-[#0B2545]">
                        IPM App No. {data.ipmApplicationNo}
                      </span>
                    ) : null}
                  </div>
                </div>

                {qrUrl && (
                  <div className="bg-white p-2 rounded-md shrink-0 w-fit">
                    <img src={qrUrl} alt={`QR code for ${data.batchCode}`} className="w-28 h-28" />
                  </div>
                )}
              </div>
            </div>

            {/* Digital Approver Chain (Zero Signature Images) */}
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h2 className="text-sm font-bold text-[#0B2545] mb-3">
                Identity-Bound Approval Chain
              </h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div>
                  <div className="text-slate-500">L1 Faculty Coordinator</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {data.l1PreApprovedName ?? 'Pending'}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {data.l1PreApprovedAt ? formatIST(data.l1PreApprovedAt) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">L2 Associate HoD</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {data.l2PreApprovedName ?? 'Pending'}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {data.l2PreApprovedAt ? formatIST(data.l2PreApprovedAt) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Post-Event Verification</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {data.postVerifiedName ?? 'Pending'}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {data.postVerifiedAt ? formatIST(data.postVerifiedAt) : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">KP Office Entry</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {data.kpEnteredName ?? 'Pending'}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {data.kpEnteredAt ? formatIST(data.kpEnteredAt) : '—'}
                  </div>
                </div>
              </div>
              {(data.isSealed || data.isFinalSealed) && (
                <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs text-emerald-800">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-emerald-200 bg-emerald-50 font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>
                      {data.isFinalSealed
                        ? 'Final Approval Sealed · Locked & Tamper-Protected'
                        : 'Digitally Verified · Locked & Tamper-Protected'}
                    </span>
                  </span>
                </div>
              )}
            </div>

            {/* Individual Daily Sheet Tabs (Attendance % Intentionally Masked) */}
            {dateTabs.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {dateTabs.map((tab) => {
                  const isSelected = activeTab?.claimDate === tab.claimDate;
                  return (
                    <button
                      key={tab.claimDate}
                      type="button"
                      onClick={() => setSelectedDate(tab.claimDate)}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md border text-xs font-semibold transition-colors ${
                        isSelected
                          ? 'bg-[#0B2545] border-[#0B2545] text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="font-mono">{formatDateDDMMYYYY(tab.claimDate)}</span>
                      <span
                        className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                          isSelected ? 'bg-white/15 text-slate-100' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {tab.sheetCode}
                      </span>
                      <span className={isSelected ? 'text-[#FEF08A]' : 'text-slate-500'}>
                        {tab.count} row{tab.count === 1 ? '' : 's'}
                      </span>
                      {tab.ipmApplicationNo && (
                        <span
                          className={`font-mono text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                            isSelected
                              ? 'bg-[#EAB308] text-[#0B2545]'
                              : 'bg-[#FEF9C3] text-amber-900 border border-[#EAB308]/40'
                          }`}
                        >
                          {tab.ipmApplicationNo}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Searchable Approved Roster (Attendance % Intentionally Masked) */}
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-[#0B2545]">
                    Approved Volunteers
                    {activeTab ? ` — ${formatDateDDMMYYYY(activeTab.claimDate)}` : ''} (
                    {activeEntries.length} row{activeEntries.length === 1 ? '' : 's'})
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {activeTab ? (
                      <>
                        Sheet <span className="font-mono font-semibold">{activeTab.sheetCode}</span>
                        {activeTab.ipmApplicationNo && (
                          <>
                            {' '}
                            · IPM <span className="font-mono font-semibold">{activeTab.ipmApplicationNo}</span>
                          </>
                        )}{' '}
                        ·{' '}
                      </>
                    ) : null}
                    Student attendance percentages are intentionally masked on this public verification page for privacy.
                  </p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search Reg No, name, class..."
                    className="w-full h-9 pl-9 pr-3 border border-slate-300 rounded-md text-xs"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs [&_th:not(:last-child)]:border-r [&_th:not(:last-child)]:border-slate-200 [&_td:not(:last-child)]:border-r [&_td:not(:last-child)]:border-slate-200">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="py-2.5 px-4 whitespace-nowrap">Reg No</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Student Name</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Class</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Date</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Exempted Periods</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {activeEntries.map((entry, idx) => (
                      <tr key={`${entry.regNo}-${entry.claimDate}-${idx}`}>
                        <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-[#0B2545]">
                          {entry.regNo}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-900">
                          {entry.studentName}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">{entry.className}</td>
                        <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                          {formatDateDDMMYYYY(entry.claimDate)}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-800">
                          {entry.periods.join(', ')}
                        </td>
                      </tr>
                    ))}
                    {activeEntries.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-slate-500">
                          No matching approved rows found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
