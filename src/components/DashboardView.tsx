import { useMemo, useState } from 'react';
import { ArrowRight, Check, Copy, ExternalLink, Plus, QrCode, Search } from 'lucide-react';
import type { EnrichedBatch, SessionUser } from '../lib/types';
import { formatDateRange, ROLE_LABELS } from '../lib/utils';
import { StatusTag } from './StatusTag';

interface DashboardViewProps {
  user: SessionUser;
  batches: EnrichedBatch[];
  onNavigate: (path: string) => void;
  onRefresh: () => void;
}

export function DashboardView({ user, batches, onNavigate }: DashboardViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTION' | 'ACTIVE' | 'DONE'>('ALL');
  const [copiedBatchId, setCopiedBatchId] = useState<string | null>(null);

  const summary = useMemo(() => {
    const awaitingL1 = batches.filter(
      (b) => b.status === 'PENDING_L1_PRE' || b.status === 'PENDING_L1_POST'
    ).length;
    const awaitingL2 = batches.filter(
      (b) => b.status === 'PENDING_L2_PRE' || b.status === 'PENDING_L2_DELTA'
    ).length;
    const readyOffice = batches.filter((b) => b.status === 'READY_FOR_OFFICE').length;
    const enteredKp = batches.filter((b) => b.status === 'ENTERED_IN_KP').length;
    const flaggedTotal = batches.reduce((acc, b) => acc + b.metrics.below75Count, 0);
    return { awaitingL1, awaitingL2, readyOffice, enteredKp, flaggedTotal };
  }, [batches]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return batches.filter((b) => {
      const sheetIpms = (b.daySheets ?? [])
        .map((ds) => ds.ipmApplicationNo ?? '')
        .join(' ');
      const matchesQ =
        !q ||
        b.eventName.toLowerCase().includes(q) ||
        b.batchCode.toLowerCase().includes(q) ||
        b.clubName.toLowerCase().includes(q) ||
        (b.ipmApplicationNo ?? '').includes(q) ||
        sheetIpms.includes(q);
      if (!matchesQ) return false;
      if (statusFilter === 'ACTION') {
        return (
          b.status === 'PENDING_L1_PRE' ||
          b.status === 'PENDING_L2_PRE' ||
          b.status === 'PENDING_L1_POST' ||
          b.status === 'PENDING_L2_DELTA' ||
          b.status === 'CHANGES_REQUESTED_PRE' ||
          b.status === 'CHANGES_REQUESTED_POST' ||
          b.status === 'EXPIRED_LOCKED' ||
          b.status === 'READY_FOR_OFFICE'
        );
      }
      if (statusFilter === 'ACTIVE') {
        return b.status === 'DRAFT' || b.status === 'PRE_APPROVED';
      }
      if (statusFilter === 'DONE') {
        return b.status === 'ENTERED_IN_KP';
      }
      return true;
    });
  }, [batches, query, statusFilter]);

  const handleCopyInviteLink = async (batch: EnrichedBatch) => {
    const url = `${window.location.origin}/join/${batch.inviteToken}`;
    await navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedBatchId(batch.id);
    setTimeout(() => setCopiedBatchId((cur) => (cur === batch.id ? null : cur)), 2000);
  };

  const isOwnClubLead = (batch: EnrichedBatch) =>
    user.role === 'CLUB_LEAD' && user.clubId === batch.clubId;

  return (
    <div className="space-y-7">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5 py-1">
        <div>
          <h1 className="text-2xl lg:text-[28px] font-bold tracking-tight text-[#0B2545]">
            {user.role === 'DOC_OFFICE_ADMIN'
              ? 'DoC Claims Overview'
              : user.role === 'FACULTY_COORDINATOR' || user.role === 'ASSOCIATE_HOD'
              ? 'Approval Overview'
              : 'Club Claim Batches'}
          </h1>
          <p className="text-sm lg:text-[15px] text-slate-600 mt-1.5">
            Signed in as {user.fullName} · {ROLE_LABELS[user.role]}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {user.role === 'CLUB_LEAD' && (
            <button
              onClick={() => onNavigate('/batches/new')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#0B2545] hover:bg-[#133660] text-white text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Create Event Batch</span>
            </button>
          )}
          {(user.role === 'FACULTY_COORDINATOR' || user.role === 'ASSOCIATE_HOD') && (
            <button
              onClick={() => onNavigate('/approvals')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-white border border-slate-300 hover:bg-slate-50 text-[#0B2545] text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <span>Open Review Queue</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
          {user.role === 'DOC_OFFICE_ADMIN' && (
            <button
              onClick={() => onNavigate('/office')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-white border border-slate-300 hover:bg-slate-50 text-[#0B2545] text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <span>Open Office Queue</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Flat Hairline KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="px-6 py-5 lg:px-7 lg:py-6">
          <div className="text-xs lg:text-[13px] font-medium text-slate-500">Total Visible Batches</div>
          <div className="mt-2 text-2xl lg:text-[32px] font-bold font-mono tabular-nums text-[#0B2545] leading-none">
            {batches.length}
          </div>
        </div>
        <div className="px-6 py-5 lg:px-7 lg:py-6">
          <div className="text-xs lg:text-[13px] font-medium text-slate-500">Awaiting L1 / L2 Review</div>
          <div className="mt-2 text-2xl lg:text-[32px] font-bold font-mono tabular-nums text-blue-700 leading-none">
            {summary.awaitingL1 + summary.awaitingL2}
          </div>
        </div>
        <div className="px-6 py-5 lg:px-7 lg:py-6">
          <div className="text-xs lg:text-[13px] font-medium text-slate-500">Ready for KP Office</div>
          <div className="mt-2 text-2xl lg:text-[32px] font-bold font-mono tabular-nums text-emerald-700 leading-none">
            {summary.readyOffice}
          </div>
        </div>
        <div className="px-6 py-5 lg:px-7 lg:py-6">
          <div className="text-xs lg:text-[13px] font-medium text-slate-500">Entered in KP</div>
          <div className="mt-2 text-2xl lg:text-[32px] font-bold font-mono tabular-nums text-slate-900 leading-none">
            {summary.enteredKp}
          </div>
        </div>
      </div>

      {/* Table Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 lg:px-6 lg:py-4.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md w-fit">
            {(
              [
                ['ALL', 'All'],
                ['ACTION', 'Needs Action'],
                ['ACTIVE', 'Draft / Live'],
                ['DONE', 'Completed'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setStatusFilter(key)}
                className={`px-3.5 py-1.5 text-xs lg:text-[13px] font-semibold rounded transition-colors whitespace-nowrap ${
                  statusFilter === key
                    ? 'bg-white text-[#0B2545] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search event, batch, IPM..."
              className="w-full h-10 pl-9 pr-3 text-sm border border-slate-200 rounded-md focus:border-[#0B2545]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse [&_th:not(:last-child)]:border-r [&_th:not(:last-child)]:border-slate-200 [&_td:not(:last-child)]:border-r [&_td:not(:last-child)]:border-slate-200">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3.5 px-5 lg:px-6 whitespace-nowrap">Batch &amp; Event</th>
                <th className="py-3.5 px-5 lg:px-6 whitespace-nowrap">IPM App No.</th>
                <th className="py-3.5 px-5 lg:px-6 whitespace-nowrap">Dates</th>
                <th className="py-3.5 px-5 lg:px-6 whitespace-nowrap text-right">Rows</th>
                <th className="py-3.5 px-5 lg:px-6 whitespace-nowrap">Status</th>
                <th className="py-3.5 px-5 lg:px-6 whitespace-nowrap text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filtered.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-4 px-5 lg:px-6">
                    <div className="font-semibold text-[#0B2545] text-[15px]">{b.eventName}</div>
                    <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-1.5">
                      <span className="font-mono">{b.batchCode}</span>
                      <span aria-hidden="true">·</span>
                      <span>{b.clubName}</span>
                    </div>
                  </td>
                  <td className="py-4 px-5 lg:px-6 font-mono tabular-nums text-[13px] text-slate-700 whitespace-nowrap">
                    {(() => {
                      const sheets = b.daySheets ?? [];
                      const assigned = sheets.filter((s) => Boolean(s.ipmApplicationNo));
                      if (sheets.length === 0) {
                        return b.ipmApplicationNo ? (
                          <span className="font-semibold text-[#0B2545]">{b.ipmApplicationNo}</span>
                        ) : (
                          <span
                            title="Legacy draft batch missing daily Yellow Form Application No."
                            className="inline-block px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-sans font-semibold"
                          >
                            Missing (0)
                          </span>
                        );
                      }
                      const tooltip = sheets
                        .map((s) => `${s.sheetCode} (${s.claimDate}): ${s.ipmApplicationNo ?? 'Missing'}`)
                        .join('\n');
                      if (assigned.length === sheets.length) {
                        const first = assigned[0].ipmApplicationNo!;
                        return sheets.length === 1 ? (
                          <span title={tooltip} className="font-semibold text-[#0B2545]">
                            {first}
                          </span>
                        ) : (
                          <span
                            title={tooltip}
                            className="inline-flex items-center gap-1.5 font-semibold text-[#0B2545]"
                          >
                            <span>{first}</span>
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-[#FEF9C3] border border-[#EAB308]/40 text-amber-900">
                              +{sheets.length - 1}
                            </span>
                          </span>
                        );
                      }
                      return (
                        <span
                          title={tooltip}
                          className="inline-block px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-sans font-semibold"
                        >
                          Missing ({assigned.length}/{sheets.length})
                        </span>
                      );
                    })()}
                  </td>
                  <td className="py-4 px-5 lg:px-6 text-[13px] text-slate-700 whitespace-nowrap">
                    {formatDateRange(b.eventStartDate, b.eventEndDate)}
                  </td>
                  <td className="py-4 px-5 lg:px-6 text-right font-mono tabular-nums text-[13px] whitespace-nowrap">
                    <span className="font-semibold text-slate-900">{b.metrics.activeRows}</span>
                    {b.metrics.below75Count > 0 && (
                      <span className="ml-1.5 text-amber-800 font-semibold">
                        ({b.metrics.below75Count} &lt;75%)
                      </span>
                    )}
                  </td>
                  <td className="py-4 px-5 lg:px-6 whitespace-nowrap">
                    <StatusTag status={b.status} short />
                  </td>
                  <td className="py-4 px-5 lg:px-6 text-right align-middle whitespace-nowrap">
                    <div className="inline-flex flex-col items-stretch gap-1.5 w-[112px]">
                      {isOwnClubLead(b) &&
                        b.inviteOpen &&
                        (b.status === 'DRAFT' || b.status === 'CHANGES_REQUESTED_PRE') && (
                          <>
                            <button
                              onClick={() => void handleCopyInviteLink(b)}
                              title="Copy volunteer team invite link"
                              className="inline-flex items-center justify-center gap-1.5 w-full px-2.5 py-1.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-[#0B2545] whitespace-nowrap"
                            >
                              {copiedBatchId === b.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-700" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedBatchId === b.id ? 'Copied' : 'Copy Invite'}</span>
                            </button>
                            <button
                              onClick={() => onNavigate(`/join/${b.inviteToken}`)}
                              title="Open volunteer team invite form"
                              className="inline-flex items-center justify-center gap-1.5 w-full px-2.5 py-1.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 whitespace-nowrap"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Open Invite</span>
                            </button>
                          </>
                        )}
                      {(b.status === 'PRE_APPROVED' ||
                        b.status === 'READY_FOR_OFFICE' ||
                        b.status === 'ENTERED_IN_KP') && (
                        <button
                          onClick={() => onNavigate(`/verify/${b.batchCode}`)}
                          title="Open Public QR Gate Pass"
                          className="inline-flex items-center justify-center gap-1.5 w-full px-2.5 py-1.5 rounded border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-600"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          <span>QR Pass</span>
                        </button>
                      )}
                      <button
                        onClick={() => {
                          if (
                            (user.role === 'FACULTY_COORDINATOR' ||
                              user.role === 'ASSOCIATE_HOD') &&
                            (b.status === 'PENDING_L1_PRE' ||
                              b.status === 'PENDING_L2_PRE' ||
                              b.status === 'PENDING_L1_POST' ||
                              b.status === 'PENDING_L2_DELTA')
                          ) {
                            onNavigate(`/approvals/${b.id}`);
                          } else {
                            onNavigate(`/batches/${b.id}`);
                          }
                        }}
                        className="inline-flex items-center justify-center w-full px-3 py-1.5 rounded border border-slate-300 hover:bg-[#0B2545] hover:text-white hover:border-[#0B2545] text-xs font-semibold text-[#0B2545] transition-colors whitespace-nowrap"
                      >
                        {(user.role === 'FACULTY_COORDINATOR' ||
                          user.role === 'ASSOCIATE_HOD') &&
                        (b.status === 'PENDING_L1_PRE' ||
                          b.status === 'PENDING_L2_PRE' ||
                          b.status === 'PENDING_L1_POST' ||
                          b.status === 'PENDING_L2_DELTA')
                          ? 'Review'
                          : 'Open'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 px-4 text-center text-sm text-slate-500">
                    No batches match your current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
