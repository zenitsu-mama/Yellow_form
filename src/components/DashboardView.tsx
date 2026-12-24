import { useMemo, useState } from 'react';
import { ArrowRight, Download, Plus, QrCode, Search } from 'lucide-react';
import type { EnrichedBatch, SessionUser } from '../lib/types';
import { ACTIVITY_CATEGORY_LABELS } from '../lib/validation';
import { downloadAuthenticatedFile } from '../lib/api';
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
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      const matchesQ =
        !q ||
        b.eventName.toLowerCase().includes(q) ||
        b.batchCode.toLowerCase().includes(q) ||
        b.clubName.toLowerCase().includes(q) ||
        (b.ipmApplicationNo ?? '').includes(q);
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

  const handleDownloadStudentCopy = async (batch: EnrichedBatch) => {
    setError(null);
    setDownloadingId(batch.id);
    try {
      await downloadAuthenticatedFile(
        `/api/batches/${batch.id}/export-pdf?type=student_copy`,
        `${batch.batchCode}_student_copy.pdf`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B2545]">
            {user.role === 'STUDENT'
              ? 'My Co-Curricular Claims'
              : user.role === 'DOC_OFFICE_ADMIN'
              ? 'DoC Claims Overview'
              : user.role === 'FACULTY_COORDINATOR' || user.role === 'ASSOCIATE_HOD'
              ? 'Approval Overview'
              : 'Club Claim Batches'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Signed in as {user.fullName} · {ROLE_LABELS[user.role]}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {(user.role === 'CLUB_LEAD' ||
            user.role === 'ASSOCIATE_HOD' ||
            user.role === 'DOC_OFFICE_ADMIN') && (
            <button
              onClick={() => onNavigate('/batches/new')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] text-white text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Create Event Batch</span>
            </button>
          )}
          {(user.role === 'FACULTY_COORDINATOR' || user.role === 'ASSOCIATE_HOD') && (
            <button
              onClick={() => onNavigate('/approvals')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-white border border-slate-300 hover:bg-slate-50 text-[#0B2545] text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <span>Open Review Queue</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
          {user.role === 'DOC_OFFICE_ADMIN' && (
            <button
              onClick={() => onNavigate('/office')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-white border border-slate-300 hover:bg-slate-50 text-[#0B2545] text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <span>Open Office Queue</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Flat Hairline KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Total Visible Batches</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#0B2545]">
            {batches.length}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Awaiting L1 / L2 Review</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-blue-700">
            {summary.awaitingL1 + summary.awaitingL2}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Ready for KP Office</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {summary.readyOffice}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Entered in KP</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {summary.enteredKp}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Table Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
                className={`px-3 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                  statusFilter === key
                    ? 'bg-white text-[#0B2545] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search event, batch, IPM..."
              className="w-full h-9 pl-9 pr-3 text-sm border border-slate-200 rounded-md focus:border-[#0B2545]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4 whitespace-nowrap">Batch &amp; Event</th>
                <th className="py-2.5 px-4 whitespace-nowrap">IPM App No.</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Dates</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Rows</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 whitespace-nowrap text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#0B2545]">{b.eventName}</div>
                    <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5">
                      <span className="font-mono">{b.batchCode}</span>
                      <span aria-hidden="true">·</span>
                      <span>{b.clubName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{ACTIVITY_CATEGORY_LABELS[b.activityType]}</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                    {b.ipmApplicationNo ? (
                      <span className="font-semibold text-[#0B2545]">{b.ipmApplicationNo}</span>
                    ) : (
                      <span className="text-slate-400">Pending</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                    {formatDateRange(b.eventStartDate, b.eventEndDate)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                    <span className="font-semibold text-slate-900">{b.metrics.activeRows}</span>
                    {b.metrics.below75Count > 0 && (
                      <span className="ml-1.5 text-amber-800 font-semibold">
                        ({b.metrics.below75Count} &lt;75%)
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <StatusTag status={b.status} short />
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      {b.status === 'ENTERED_IN_KP' && user.role === 'STUDENT' && (
                        <button
                          onClick={() => void handleDownloadStudentCopy(b)}
                          disabled={downloadingId === b.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Student Copy</span>
                        </button>
                      )}
                      {(b.status === 'PRE_APPROVED' ||
                        b.status === 'READY_FOR_OFFICE' ||
                        b.status === 'ENTERED_IN_KP') && (
                        <button
                          onClick={() => onNavigate(`/verify/${b.batchCode}`)}
                          title="Open Public QR Gate Pass"
                          className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-600"
                        >
                          <QrCode className="w-3.5 h-3.5" />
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
                        className="px-3 py-1.5 rounded border border-slate-300 hover:bg-[#0B2545] hover:text-white hover:border-[#0B2545] text-xs font-semibold text-[#0B2545] transition-colors whitespace-nowrap"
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

      {/* Quick Volunteer Self-Entry Helper for Students / Demo */}
      <div className="bg-[#FEF9C3]/60 border border-[#EAB308]/40 rounded-lg px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-[#0B2545]">
            Volunteer Self-Entry Link Demo
          </div>
          <p className="text-xs text-slate-700 mt-0.5">
            Preview the mobile-first 5-field volunteer intake form for open draft batch <span className="font-mono font-semibold">DOC-2026-0044</span> (Analytica Caseathon 2026).
          </p>
        </div>
        <button
          onClick={() => onNavigate('/join/analytica-caseathon-open')}
          className="px-3.5 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] text-white text-xs font-semibold whitespace-nowrap shrink-0"
        >
          Open Self-Entry Form
        </button>
      </div>
    </div>
  );
}
