import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const userRoleEnum = pgEnum('user_role', [
  'STUDENT',
  'CLUB_LEAD',
  'FACULTY_COORDINATOR',
  'ASSOCIATE_HOD',
  'DOC_OFFICE_ADMIN',
]);

export const activityCategoryEnum = pgEnum('activity_category', [
  'CO_CURRICULAR',
  'EXTRA_CURRICULAR',
  'DEPARTMENTAL_ACTIVITIES',
]);

export const batchStatusEnum = pgEnum('batch_status', [
  'DRAFT',
  'PENDING_L1_PRE',
  'CHANGES_REQUESTED_PRE',
  'PENDING_L2_PRE',
  'PRE_APPROVED',
  'PENDING_L1_POST',
  'PENDING_L2_DELTA',
  'CHANGES_REQUESTED_POST',
  'EXPIRED_LOCKED',
  'READY_FOR_OFFICE',
  'ENTERED_IN_KP',
  'REJECTED',
]);

export const entryStateEnum = pgEnum('entry_state', [
  'PRE_SUBMITTED',
  'PRE_APPROVED',
  'REMOVED_BY_APPROVER',
  'REMOVED_POST_EVENT',
  'ADDED_POST_EVENT',
  'VERIFIED_FINAL',
]);

// Firebase Auth synchronized users table
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 1. Clubs Directory
export const clubs = pgTable('clubs', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 2. Privileged Users Allowlist (Strictly @christuniversity.in)
export const usersRoles = pgTable('users_roles', {
  email: text('email').primaryKey(),
  fullName: text('full_name').notNull(),
  role: userRoleEnum('role').notNull(),
  clubId: uuid('club_id').references(() => clubs.id),
  isActive: boolean('is_active').default(true).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 3. Club Faculty Coordinators Mapping (Max 3 active per club enforced in DB transaction)
export const clubFacultyMap = pgTable(
  'club_faculty_map',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clubId: uuid('club_id')
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    facultyEmail: text('faculty_email')
      .notNull()
      .references(() => usersRoles.email, { onDelete: 'cascade' }),
    isActive: boolean('is_active').default(true).notNull(),
  },
  (table) => [
    uniqueIndex('uq_club_faculty_pair').on(table.clubId, table.facultyEmail),
  ]
);

// 4. Master Claim Batches
export const claimBatches = pgTable(
  'claim_batches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    batchCode: text('batch_code').notNull().unique(),
    ipmApplicationNo: text('ipm_application_no').unique(),
    clubId: uuid('club_id')
      .notNull()
      .references(() => clubs.id),
    eventName: text('event_name').notNull(),
    activityType: activityCategoryEnum('activity_type')
      .default('DEPARTMENTAL_ACTIVITIES')
      .notNull(),
    purpose: text('purpose').notNull(),
    additionalDetails: text('additional_details'),
    eventStartDate: text('event_start_date').notNull(), // YYYY-MM-DD
    eventEndDate: text('event_end_date').notNull(),     // YYYY-MM-DD
    postDeadlineAt: timestamp('post_deadline_at', { withTimezone: true }).notNull(),
    lateOverrideGranted: boolean('late_override_granted').default(false).notNull(),
    lateOverrideBy: text('late_override_by').references(() => usersRoles.email),
    lateOverrideReason: text('late_override_reason'),
    lateOverrideRequestedReason: text('late_override_requested_reason'),
    inviteToken: text('invite_token').notNull().unique(),
    inviteOpen: boolean('invite_open').default(true).notNull(),
    status: batchStatusEnum('status').default('DRAFT').notNull(),
    submittedByEmail: text('submitted_by_email').notNull(),
    l1PreApprovedBy: text('l1_pre_approved_by').references(() => usersRoles.email),
    l1PreApprovedAt: timestamp('l1_pre_approved_at', { withTimezone: true }),
    l2PreApprovedBy: text('l2_pre_approved_by').references(() => usersRoles.email),
    l2PreApprovedAt: timestamp('l2_pre_approved_at', { withTimezone: true }),
    preApprovalHash: text('pre_approval_hash'),
    postVerifiedBy: text('post_verified_by').references(() => usersRoles.email),
    postVerifiedAt: timestamp('post_verified_at', { withTimezone: true }),
    finalApprovalHash: text('final_approval_hash'),
    kpEnteredBy: text('kp_entered_by').references(() => usersRoles.email),
    kpEnteredAt: timestamp('kp_entered_at', { withTimezone: true }),
    lastComment: text('last_comment'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_batches_status_club').on(table.status, table.clubId)]
);

// 5. Claim Entries (1 row = 1 student on 1 date)
export const claimEntries = pgTable(
  'claim_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => claimBatches.id, { onDelete: 'cascade' }),
    regNo: text('reg_no').notNull(),
    studentName: text('student_name').notNull(),
    studentEmail: text('student_email'),
    submittedByEmail: text('submitted_by_email'),
    className: text('class_name').notNull(),
    roleInEvent: text('role_in_event').default('Volunteer').notNull(),
    claimDate: text('claim_date').notNull(), // YYYY-MM-DD
    periods: text('periods').array().notNull(),
    attendanceWithoutClaims: numeric('attendance_without_claims', { precision: 5, scale: 2 }).notNull(),
    attendanceWithClaims: numeric('attendance_with_claims', { precision: 5, scale: 2 }).notNull(),
    isBelow75Flag: boolean('is_below_75_flag').default(false).notNull(),
    entryStatus: entryStateEnum('entry_status').default('PRE_SUBMITTED').notNull(),
    inPreApprovalSnapshot: boolean('in_pre_approval_snapshot').default(false).notNull(),
    preApprovedPeriods: text('pre_approved_periods').array(),
    exclusionReason: text('exclusion_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_batch_reg_date').on(table.batchId, table.regNo, table.claimDate),
    index('idx_entries_reg_date').on(table.regNo, table.claimDate),
    index('idx_entries_batch_state').on(table.batchId, table.entryStatus),
  ]
);

// 5b. Daily Claim Sheets (strictly 1 date per claim sheet; unique per batch + claim_date)
export const batchDaySheets = pgTable(
  'batch_day_sheets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => claimBatches.id, { onDelete: 'cascade' }),
    claimDate: text('claim_date').notNull(), // YYYY-MM-DD
    sheetCode: text('sheet_code').notNull().unique(),
    ipmApplicationNo: text('ipm_application_no').unique(),
    kpEnteredBy: text('kp_entered_by').references(() => usersRoles.email),
    kpEnteredAt: timestamp('kp_entered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_batch_day_sheet').on(table.batchId, table.claimDate),
    index('idx_day_sheets_batch').on(table.batchId),
  ]
);

// 6. Immutable Approval & Action Audit Log (INSERT-only in app code)
export const approvalAuditLogs = pgTable('approval_audit_logs', {
  id: serial('id').primaryKey(),
  batchId: uuid('batch_id')
    .notNull()
    .references(() => claimBatches.id, { onDelete: 'cascade' }),
  actorEmail: text('actor_email').notNull(),
  actorRole: userRoleEnum('actor_role').notNull(),
  action: text('action').notNull(),
  fromStatus: batchStatusEnum('from_status'),
  toStatus: batchStatusEnum('to_status'),
  comment: text('comment'),
  rosterHash: text('roster_hash'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 7. Transactional Email Outbox Log
export const emailLogs = pgTable('email_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  batchId: uuid('batch_id').references(() => claimBatches.id, { onDelete: 'set null' }),
  recipients: text('recipients').array().notNull(),
  subject: text('subject').notNull(),
  bodyPreview: text('body_preview').notNull(),
  mode: text('mode').notNull(), // 'RESEND' | 'DEV_LOG'
  sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow().notNull(),
});

export const clubsRelations = relations(clubs, ({ many }) => ({
  batches: many(claimBatches),
  facultyMaps: many(clubFacultyMap),
}));

export const batchesRelations = relations(claimBatches, ({ one, many }) => ({
  club: one(clubs, { fields: [claimBatches.clubId], references: [clubs.id] }),
  entries: many(claimEntries),
  daySheets: many(batchDaySheets),
  auditLogs: many(approvalAuditLogs),
}));

export const batchDaySheetsRelations = relations(batchDaySheets, ({ one }) => ({
  batch: one(claimBatches, { fields: [batchDaySheets.batchId], references: [claimBatches.id] }),
}));

export const entriesRelations = relations(claimEntries, ({ one }) => ({
  batch: one(claimBatches, { fields: [claimEntries.batchId], references: [claimBatches.id] }),
}));
