import type { BatchStatus, EntryState, UserRole } from './types';

export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ');
}

export function formatIST(iso: string | null | undefined, includeTime = true): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const opts: Intl.DateTimeFormatOptions = {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(includeTime ? { hour: '2-digit', minute: '2-digit', hour12: true } : {}),
  };
  return `${new Intl.DateTimeFormat('en-IN', opts).format(date)}${includeTime ? ' IST' : ''}`;
}

export function formatShortDate(isoDate: string): string {
  if (!isoDate) return '—';
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateRange(start: string, end: string): string {
  if (start === end) return formatShortDate(start);
  const s = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  if (s.getUTCMonth() === e.getUTCMonth() && s.getUTCFullYear() === e.getUTCFullYear()) {
    return `${String(s.getUTCDate()).padStart(2, '0')}–${formatShortDate(end)}`;
  }
  return `${formatShortDate(start)} – ${formatShortDate(end)}`;
}

export function formatCountdown(targetIso: string): {
  label: string;
  expired: boolean;
  urgent: boolean;
  hoursRemaining: number;
} {
  const diffMs = new Date(targetIso).getTime() - Date.now();
  if (diffMs <= 0) {
    return { label: 'Deadline passed', expired: true, urgent: true, hoursRemaining: 0 };
  }
  const totalMinutes = Math.floor(diffMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return {
    label: `${hours}h ${String(minutes).padStart(2, '0')}m remaining`,
    expired: false,
    urgent: hours < 24,
    hoursRemaining: hours,
  };
}

export const ROLE_LABELS: Record<UserRole, string> = {
  STUDENT: 'Student Volunteer',
  CLUB_LEAD: 'Club Lead',
  FACULTY_COORDINATOR: 'Faculty Coordinator',
  ASSOCIATE_HOD: 'Associate HoD',
  DOC_OFFICE_ADMIN: 'DoC Office Admin',
};

export const STATUS_META: Record<
  BatchStatus,
  { label: string; shortLabel: string; className: string; description: string }
> = {
  DRAFT: {
    label: 'Draft',
    shortLabel: 'Draft',
    className: 'text-slate-700 bg-slate-100 border-slate-200',
    description: 'Collecting roster via self-entry link or bulk upload.',
  },
  PENDING_L1_PRE: {
    label: 'Awaiting L1 Faculty',
    shortLabel: 'L1 Pending',
    className: 'text-blue-700 bg-blue-50 border-blue-200',
    description: 'Sent to mapped Club Faculty Coordinators (first to approve advances L1).',
  },
  CHANGES_REQUESTED_PRE: {
    label: 'Edits Requested (Pre)',
    shortLabel: 'Edits Requested',
    className: 'text-amber-800 bg-amber-50 border-amber-200',
    description: 'Returned to Club Lead for corrections before re-submission.',
  },
  PENDING_L2_PRE: {
    label: 'Awaiting Associate HoD',
    shortLabel: 'L2 Pending',
    className: 'text-blue-700 bg-blue-50 border-blue-200',
    description: 'L1 cleared. Waiting for Associate HoD sign-off to seal pre-approval.',
  },
  PRE_APPROVED: {
    label: 'Pre-Approved',
    shortLabel: 'Pre-Approved',
    className: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    description: 'Digitally verified and locked. Live QR Gate Pass active; complete post-event verification within 3 days.',
  },
  PENDING_L1_POST: {
    label: 'Awaiting Post-Event FC',
    shortLabel: 'Post-Event L1',
    className: 'text-blue-700 bg-blue-50 border-blue-200',
    description: 'IPM Application No. linked. Faculty Coordinator verifying final attendance.',
  },
  PENDING_L2_DELTA: {
    label: 'Delta Flagged (L2 HoD)',
    shortLabel: 'Delta Flagged',
    className: 'text-violet-700 bg-violet-50 border-violet-200',
    description: 'Post-event roster added students, dates, or periods requiring Associate HoD re-approval.',
  },
  CHANGES_REQUESTED_POST: {
    label: 'Edits Requested (Post)',
    shortLabel: 'Post Edits',
    className: 'text-amber-800 bg-amber-50 border-amber-200',
    description: 'Returned to Club Lead to fix post-event attendance records.',
  },
  EXPIRED_LOCKED: {
    label: 'Expired & Locked',
    shortLabel: 'Expired',
    className: 'text-red-700 bg-red-50 border-red-200',
    description: 'Passed 72-hour post-event deadline. Associate HoD Late Override required.',
  },
  READY_FOR_OFFICE: {
    label: 'Ready for KP Office',
    shortLabel: 'Ready for KP',
    className: 'text-emerald-800 bg-emerald-50 border-emerald-300',
    description: 'Verified end-to-end. Ready for DoC Office 13-column Excel export and manual KP entry.',
  },
  ENTERED_IN_KP: {
    label: 'Entered in KP',
    shortLabel: 'Entered in KP',
    className: 'text-emerald-800 bg-emerald-100 border-emerald-300',
    description: 'Recorded in KnowledgePro. Digital Student Copy receipts issued.',
  },
  REJECTED: {
    label: 'Rejected',
    shortLabel: 'Rejected',
    className: 'text-red-700 bg-red-50 border-red-200',
    description: 'Batch rejected and closed.',
  },
};

export const ENTRY_STATE_LABELS: Record<EntryState, { label: string; className: string }> = {
  PRE_SUBMITTED: { label: 'Submitted', className: 'text-slate-600' },
  PRE_APPROVED: { label: 'Pre-Approved', className: 'text-emerald-700' },
  REMOVED_BY_APPROVER: { label: 'Excluded by Approver', className: 'text-red-700 line-through' },
  REMOVED_POST_EVENT: { label: 'No-Show / Removed', className: 'text-red-700 line-through' },
  ADDED_POST_EVENT: { label: 'Added Post-Event', className: 'text-violet-700 font-medium' },
  VERIFIED_FINAL: { label: 'Verified Final', className: 'text-emerald-700 font-medium' },
};

export const ACTION_LABELS: Record<string, string> = {
  CREATE_BATCH: 'Batch Created',
  SUBMIT_PRE: 'Submitted for L1 Pre-Approval',
  L1_PRE_APPROVE: 'L1 Faculty Pre-Approved',
  L2_PRE_APPROVE: 'L2 Associate HoD Sealed Pre-Approval',
  REQUEST_CHANGES_PRE: 'Requested Pre-Approval Edits',
  REJECT: 'Batch Rejected',
  LINK_IPM_NO: 'Assigned Yellow Form App No.',
  OVERRIDE_IPM_NO: 'Replaced Locked Yellow Form App No.',
  UPDATE_CLAIM_DATE: 'Updated Claim Sheet Date',
  SUBMIT_POST: 'Submitted Post-Event Verification',
  L1_POST_VERIFY: 'Faculty Verified Post-Event',
  L2_DELTA_APPROVE: 'Associate HoD Approved Delta Additions',
  REQUEST_CHANGES_POST: 'Requested Post-Event Edits',
  REQUEST_LATE_OVERRIDE: 'Requested Late Override',
  LATE_OVERRIDE: 'Associate HoD Granted Late Override',
  AUTO_EXPIRE: 'Auto-Locked (3-Day Deadline Passed)',
  EXPORT_XLSX: 'Exported Single-Date KP Excel',
  EXPORT_XLSX_ZIP: 'Exported Daily Claim Sheets (.zip)',
  EXPORT_PDF: 'Downloaded Daily Sheet PDF',
  MARK_DAY_KP_ENTERED: 'Marked Daily Sheet Entered in KP',
  MARK_KP_ENTERED: 'Marked Batch Entered in KnowledgePro',
  EXCLUDE_ENTRY: 'Excluded Student Row',
};
