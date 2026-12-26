export type UserRole =
  | 'STUDENT'
  | 'CLUB_LEAD'
  | 'FACULTY_COORDINATOR'
  | 'ASSOCIATE_HOD'
  | 'DOC_OFFICE_ADMIN';

export type ActivityCategory =
  | 'CO_CURRICULAR'
  | 'EXTRA_CURRICULAR'
  | 'DEPARTMENTAL_ACTIVITIES';

export type BatchStatus =
  | 'DRAFT'
  | 'PENDING_L1_PRE'
  | 'CHANGES_REQUESTED_PRE'
  | 'PENDING_L2_PRE'
  | 'PRE_APPROVED'
  | 'PENDING_L1_POST'
  | 'PENDING_L2_DELTA'
  | 'CHANGES_REQUESTED_POST'
  | 'EXPIRED_LOCKED'
  | 'READY_FOR_OFFICE'
  | 'ENTERED_IN_KP'
  | 'REJECTED';

export type EntryState =
  | 'PRE_SUBMITTED'
  | 'PRE_APPROVED'
  | 'REMOVED_BY_APPROVER'
  | 'REMOVED_POST_EVENT'
  | 'ADDED_POST_EVENT'
  | 'VERIFIED_FINAL';

export interface Club {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  createdAt: string;
}

export interface UserRoleRecord {
  email: string;
  fullName: string;
  role: UserRole;
  clubId: string | null;
  isActive: boolean;
  updatedAt: string;
}

export interface ClubFacultyMap {
  id: string;
  clubId: string;
  facultyEmail: string;
  isActive: boolean;
}

export interface ClaimBatch {
  id: string;
  batchCode: string;
  ipmApplicationNo: string | null;
  clubId: string;
  eventName: string;
  activityType: ActivityCategory;
  purpose: string;
  additionalDetails: string | null;
  eventStartDate: string; // YYYY-MM-DD
  eventEndDate: string;   // YYYY-MM-DD
  postDeadlineAt: string; // ISO string corresponding to event_end_date + 3d 23:59:59 IST
  lateOverrideGranted: boolean;
  lateOverrideBy: string | null;
  lateOverrideReason: string | null;
  lateOverrideRequestedReason: string | null;
  inviteToken: string;
  inviteOpen: boolean;
  status: BatchStatus;
  submittedByEmail: string;
  l1PreApprovedBy: string | null;
  l1PreApprovedAt: string | null;
  l2PreApprovedBy: string | null;
  l2PreApprovedAt: string | null;
  preApprovalHash: string | null;
  postVerifiedBy: string | null;
  postVerifiedAt: string | null;
  finalApprovalHash: string | null;
  kpEnteredBy: string | null;
  kpEnteredAt: string | null;
  lastComment: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClaimEntry {
  id: string;
  batchId: string;
  regNo: string;
  studentName: string;
  studentEmail: string | null;
  submittedByEmail: string | null;
  className: string;
  roleInEvent: string;
  claimDate: string; // YYYY-MM-DD
  periods: string[];
  attendanceWithoutClaims: number;
  attendanceWithClaims: number;
  isBelow75Flag: boolean;
  entryStatus: EntryState;
  inPreApprovalSnapshot: boolean;
  preApprovedPeriods: string[] | null;
  exclusionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: number;
  batchId: string;
  actorEmail: string;
  actorRole: UserRole;
  action: string;
  fromStatus: BatchStatus | null;
  toStatus: BatchStatus | null;
  comment: string | null;
  rosterHash: string | null;
  createdAt: string;
}

export interface EmailLog {
  id: string;
  batchId: string | null;
  to: string[];
  subject: string;
  bodyPreview: string;
  mode: 'RESEND' | 'DEV_LOG';
  sentAt: string;
}

export interface OverlapWarning {
  entryId?: string;
  regNo: string;
  claimDate: string;
  overlappingBatchCode: string;
  overlappingEventName: string;
  overlappingPeriods: string[];
}

export interface SessionUser {
  email: string;
  fullName: string;
  role: UserRole;
  clubId: string | null;
  assignedClubIds: string[];
}

export interface BatchMetrics {
  totalStudents: number;
  totalRows: number;
  below75Count: number;
  removedCount: number;
  addedCount: number;
  activeRows: number;
}

export interface BatchDaySheet {
  id: string;
  batchId: string;
  claimDate: string; // YYYY-MM-DD
  sheetCode: string;
  ipmApplicationNo: string | null;
  kpEnteredBy: string | null;
  kpEnteredAt: string | null;
  studentCount: number;
  activeRows: number;
  totalRows: number;
  flaggedCount: number;
  removedCount: number;
  addedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface EnrichedBatch extends ClaimBatch {
  clubName: string;
  clubCode: string;
  metrics: BatchMetrics;
  daySheets?: BatchDaySheet[];
  entries?: ClaimEntry[];
  auditLogs?: AuditLog[];
  overlaps?: OverlapWarning[];
  facultyApprovers?: { email: string; fullName: string }[];
}

export interface PublicVerifyResponse {
  batchCode: string;
  eventName: string;
  clubName: string;
  clubCode: string;
  activityType: ActivityCategory;
  purpose: string;
  eventStartDate: string;
  eventEndDate: string;
  ipmApplicationNo: string | null;
  status: BatchStatus;
  isSealed: boolean;
  isFinalSealed: boolean;
  l1PreApprovedBy: string | null;
  l1PreApprovedName: string | null;
  l1PreApprovedAt: string | null;
  l2PreApprovedBy: string | null;
  l2PreApprovedName: string | null;
  l2PreApprovedAt: string | null;
  postVerifiedBy: string | null;
  postVerifiedName: string | null;
  postVerifiedAt: string | null;
  kpEnteredBy: string | null;
  kpEnteredName: string | null;
  kpEnteredAt: string | null;
  daySheets?: {
    claimDate: string;
    sheetCode: string;
    ipmApplicationNo: string | null;
    kpEnteredAt: string | null;
    activeRows: number;
  }[];
  entries: {
    regNo: string;
    studentName: string;
    className: string;
    roleInEvent: string;
    claimDate: string;
    periods: string[];
    entryStatus: EntryState;
  }[];
}
