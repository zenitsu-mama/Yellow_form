import crypto from 'crypto';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  approvalAuditLogs,
  batchDaySheets,
  claimBatches,
  claimEntries,
  clubFacultyMap,
  clubs,
  emailLogs,
  users,
  usersRoles,
} from './schema.ts';
import type {
  AuditLog,
  BatchDaySheet,
  BatchMetrics,
  BatchStatus,
  ClaimBatch,
  ClaimEntry,
  EmailLog,
  EnrichedBatch,
  OverlapWarning,
  SessionUser,
  UserRole,
  UserRoleRecord,
} from '../lib/types.ts';
import { computePostDeadlineIso } from '../lib/validation.ts';

function wrapDbError(context: string, error: unknown): Error {
  console.error(`Database error (${context}):`, error);
  return new Error('Database operation failed. Please try again later.', { cause: error });
}

function daysFromToday(offsetDays: number): string {
  const dt = new Date(Date.now() + offsetDays * 86400000);
  const ist = new Date(dt.getTime() + 5.5 * 3600000);
  return ist.toISOString().slice(0, 10);
}

export function mapBatchRow(row: typeof claimBatches.$inferSelect): ClaimBatch {
  return {
    id: row.id,
    batchCode: row.batchCode,
    ipmApplicationNo: row.ipmApplicationNo,
    clubId: row.clubId,
    eventName: row.eventName,
    activityType: row.activityType,
    purpose: row.purpose,
    additionalDetails: row.additionalDetails,
    eventStartDate: row.eventStartDate,
    eventEndDate: row.eventEndDate,
    postDeadlineAt: row.postDeadlineAt.toISOString(),
    lateOverrideGranted: row.lateOverrideGranted,
    lateOverrideBy: row.lateOverrideBy,
    lateOverrideReason: row.lateOverrideReason,
    lateOverrideRequestedReason: row.lateOverrideRequestedReason,
    inviteToken: row.inviteToken,
    inviteOpen: row.inviteOpen,
    status: row.status,
    submittedByEmail: row.submittedByEmail,
    l1PreApprovedBy: row.l1PreApprovedBy,
    l1PreApprovedAt: row.l1PreApprovedAt ? row.l1PreApprovedAt.toISOString() : null,
    l2PreApprovedBy: row.l2PreApprovedBy,
    l2PreApprovedAt: row.l2PreApprovedAt ? row.l2PreApprovedAt.toISOString() : null,
    preApprovalHash: row.preApprovalHash,
    postVerifiedBy: row.postVerifiedBy,
    postVerifiedAt: row.postVerifiedAt ? row.postVerifiedAt.toISOString() : null,
    finalApprovalHash: row.finalApprovalHash,
    kpEnteredBy: row.kpEnteredBy,
    kpEnteredAt: row.kpEnteredAt ? row.kpEnteredAt.toISOString() : null,
    lastComment: row.lastComment,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapEntryRow(row: typeof claimEntries.$inferSelect): ClaimEntry {
  return {
    id: row.id,
    batchId: row.batchId,
    regNo: row.regNo,
    studentName: row.studentName,
    studentEmail: row.studentEmail,
    submittedByEmail: row.submittedByEmail ?? null,
    className: row.className,
    roleInEvent: row.roleInEvent,
    claimDate: row.claimDate,
    periods: row.periods,
    attendanceWithoutClaims: Number(row.attendanceWithoutClaims),
    attendanceWithClaims: Number(row.attendanceWithClaims),
    isBelow75Flag: row.isBelow75Flag,
    entryStatus: row.entryStatus,
    inPreApprovalSnapshot: row.inPreApprovalSnapshot,
    preApprovedPeriods: row.preApprovedPeriods,
    exclusionReason: row.exclusionReason,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapAuditRow(row: typeof approvalAuditLogs.$inferSelect): AuditLog {
  return {
    id: row.id,
    batchId: row.batchId,
    actorEmail: row.actorEmail,
    actorRole: row.actorRole,
    action: row.action,
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    comment: row.comment,
    rosterHash: row.rosterHash,
    createdAt: row.createdAt.toISOString(),
  };
}

export function mapEmailRow(row: typeof emailLogs.$inferSelect): EmailLog {
  return {
    id: row.id,
    batchId: row.batchId,
    to: row.recipients,
    subject: row.subject,
    bodyPreview: row.bodyPreview,
    mode: row.mode === 'RESEND' ? 'RESEND' : 'DEV_LOG',
    sentAt: row.sentAt.toISOString(),
  };
}

export function mapUserRoleRow(row: typeof usersRoles.$inferSelect): UserRoleRecord {
  return {
    email: row.email,
    fullName: row.fullName,
    role: row.role,
    clubId: row.clubId,
    isActive: row.isActive,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function computeCanonicalRosterHash(entries: ClaimEntry[], stage: 'PRE' | 'FINAL'): string {
  const filtered = entries
    .filter((e) =>
      stage === 'PRE' ? e.entryStatus === 'PRE_APPROVED' : e.entryStatus === 'VERIFIED_FINAL'
    )
    .sort((a, b) => {
      if (a.claimDate !== b.claimDate) return a.claimDate.localeCompare(b.claimDate);
      return a.regNo.localeCompare(b.regNo);
    });

  const payload =
    filtered.length > 0
      ? filtered.map((e) => `${e.regNo}|${e.claimDate}|${e.periods.join(',')}`).join('\n')
      : 'EMPTY';

  return crypto.createHash('sha256').update(payload).digest('hex');
}

export function computeBatchMetrics(entries: ClaimEntry[]): BatchMetrics {
  const activeEntries = entries.filter(
    (e) => e.entryStatus !== 'REMOVED_BY_APPROVER' && e.entryStatus !== 'REMOVED_POST_EVENT'
  );
  return {
    totalStudents: new Set(activeEntries.map((e) => e.regNo)).size,
    totalRows: entries.length,
    activeRows: activeEntries.length,
    below75Count: activeEntries.filter((e) => e.isBelow75Flag).length,
    removedCount: entries.filter(
      (e) => e.entryStatus === 'REMOVED_BY_APPROVER' || e.entryStatus === 'REMOVED_POST_EVENT'
    ).length,
    addedCount: entries.filter((e) => e.entryStatus === 'ADDED_POST_EVENT').length,
  };
}

export function buildDaySheetsForEntries(
  sheetRows: (typeof batchDaySheets.$inferSelect)[],
  entries: ClaimEntry[]
): BatchDaySheet[] {
  const byDate = new Map<string, ClaimEntry[]>();
  for (const e of entries) {
    const list = byDate.get(e.claimDate) ?? [];
    list.push(e);
    byDate.set(e.claimDate, list);
  }
  return [...sheetRows]
    .sort((a, b) => a.claimDate.localeCompare(b.claimDate))
    .map((s) => {
      const dateEntries = byDate.get(s.claimDate) ?? [];
      const active = dateEntries.filter(
        (e) => e.entryStatus !== 'REMOVED_BY_APPROVER' && e.entryStatus !== 'REMOVED_POST_EVENT'
      );
      return {
        id: s.id,
        batchId: s.batchId,
        claimDate: s.claimDate,
        sheetCode: s.sheetCode,
        ipmApplicationNo: s.ipmApplicationNo,
        kpEnteredBy: s.kpEnteredBy,
        kpEnteredAt: s.kpEnteredAt ? s.kpEnteredAt.toISOString() : null,
        studentCount: new Set(active.map((e) => e.regNo)).size,
        activeRows: active.length,
        totalRows: dateEntries.length,
        flaggedCount: active.filter((e) => e.isBelow75Flag).length,
        removedCount: dateEntries.filter(
          (e) => e.entryStatus === 'REMOVED_BY_APPROVER' || e.entryStatus === 'REMOVED_POST_EVENT'
        ).length,
        addedCount: dateEntries.filter((e) => e.entryStatus === 'ADDED_POST_EVENT').length,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
      };
    });
}

export async function syncBatchDaySheets(batchId: string): Promise<(typeof batchDaySheets.$inferSelect)[]> {
  try {
    const [batch] = await db
      .select()
      .from(claimBatches)
      .where(eq(claimBatches.id, batchId))
      .limit(1);
    if (!batch) return [];

    const entryDatesRows = await db
      .select({ claimDate: claimEntries.claimDate })
      .from(claimEntries)
      .where(eq(claimEntries.batchId, batchId));

    const distinctDates = Array.from(new Set(entryDatesRows.map((r) => r.claimDate))).sort();

    const existingSheets = await db
      .select()
      .from(batchDaySheets)
      .where(eq(batchDaySheets.batchId, batchId))
      .orderBy(asc(batchDaySheets.claimDate));

    const existingByDate = new Map(existingSheets.map((s) => [s.claimDate, s]));
    const usedCodes = new Set(existingSheets.map((s) => s.sheetCode));
    const missingDates = distinctDates.filter((d) => !existingByDate.has(d));

    if (missingDates.length > 0) {
      let seq = 1;
      for (const d of missingDates) {
        let code = `${batch.batchCode}-D${seq}`;
        while (usedCodes.has(code)) {
          seq += 1;
          code = `${batch.batchCode}-D${seq}`;
        }
        // Check if this single-date batch can safely inherit its legacy IPM Application No.
        const canInheritIpm =
          distinctDates.length === 1 &&
          Boolean(batch.ipmApplicationNo) &&
          existingSheets.length === 0;

        let inheritedIpm: string | null = null;
        if (canInheritIpm && batch.ipmApplicationNo) {
          const [taken] = await db
            .select({ id: batchDaySheets.id })
            .from(batchDaySheets)
            .where(eq(batchDaySheets.ipmApplicationNo, batch.ipmApplicationNo))
            .limit(1);
          if (!taken) inheritedIpm = batch.ipmApplicationNo;
        }

        await db
          .insert(batchDaySheets)
          .values({
            batchId: batch.id,
            claimDate: d,
            sheetCode: code,
            ipmApplicationNo: inheritedIpm,
          })
          .onConflictDoNothing();
        usedCodes.add(code);
        seq += 1;
      }
    }

    return await db
      .select()
      .from(batchDaySheets)
      .where(eq(batchDaySheets.batchId, batchId))
      .orderBy(asc(batchDaySheets.claimDate));
  } catch (err) {
    throw wrapDbError('syncBatchDaySheets', err);
  }
}

export async function syncAllBatchDaySheets(): Promise<void> {
  const allBatches = await db.select({ id: claimBatches.id }).from(claimBatches);
  for (const b of allBatches) {
    await syncBatchDaySheets(b.id);
  }
}

let seedPromise: Promise<void> | null = null;

export async function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeedOnce()
      .then(() => syncAllBatchDaySheets())
      .catch((err) => {
        seedPromise = null;
        throw wrapDbError('ensureSeeded', err);
      });
  }
  return seedPromise;
}

async function runSeedOnce(): Promise<void> {
  const existingClubs = await db.select({ id: clubs.id }).from(clubs).limit(1);
  if (existingClubs.length > 0) return;

  const [clubAnalytica] = await db
    .insert(clubs)
    .values({ code: 'DOC_ANALYTICA', name: 'DoC Analytica' })
    .onConflictDoNothing()
    .returning();
  const [clubDocmun] = await db
    .insert(clubs)
    .values({ code: 'DOCMUNSOC', name: 'DOCMUN Society' })
    .onConflictDoNothing()
    .returning();
  const [clubCuca] = await db
    .insert(clubs)
    .values({ code: 'CUCA', name: 'Commerce Association (CUCA)' })
    .onConflictDoNothing()
    .returning();

  const allClubs = await db.select().from(clubs);
  const byCode = new Map(allClubs.map((c) => [c.code, c]));
  const analytica = clubAnalytica ?? byCode.get('DOC_ANALYTICA')!;
  const docmun = clubDocmun ?? byCode.get('DOCMUNSOC')!;
  const cuca = clubCuca ?? byCode.get('CUCA')!;

  await db
    .insert(usersRoles)
    .values([
      { email: 'anusha.iyer@christuniversity.in', fullName: 'Dr. Anusha Srinivasan Iyer', role: 'ASSOCIATE_HOD', clubId: null },
      { email: 'doc.office@christuniversity.in', fullName: 'Savitha Rao', role: 'DOC_OFFICE_ADMIN', clubId: null },
      { email: 'arjun.menon@christuniversity.in', fullName: 'Prof. Arjun Menon', role: 'FACULTY_COORDINATOR', clubId: null },
      { email: 'meera.nair@christuniversity.in', fullName: 'Dr. Meera Nair', role: 'FACULTY_COORDINATOR', clubId: null },
      { email: 'rohan.kulkarni@christuniversity.in', fullName: 'Prof. Rohan Kulkarni', role: 'FACULTY_COORDINATOR', clubId: null },
      { email: 'analytica.lead@christuniversity.in', fullName: 'Riya Sharma', role: 'CLUB_LEAD', clubId: analytica.id },
      { email: 'docmun.lead@christuniversity.in', fullName: 'Kabir Verma', role: 'CLUB_LEAD', clubId: docmun.id },
      { email: 'cuca.lead@christuniversity.in', fullName: 'Nisha Krishnan', role: 'CLUB_LEAD', clubId: cuca.id },
    ])
    .onConflictDoNothing();

  await db
    .insert(clubFacultyMap)
    .values([
      { clubId: analytica.id, facultyEmail: 'arjun.menon@christuniversity.in' },
      { clubId: analytica.id, facultyEmail: 'meera.nair@christuniversity.in' },
      { clubId: analytica.id, facultyEmail: 'rohan.kulkarni@christuniversity.in' },
      { clubId: docmun.id, facultyEmail: 'meera.nair@christuniversity.in' },
      { clubId: docmun.id, facultyEmail: 'rohan.kulkarni@christuniversity.in' },
      { clubId: cuca.id, facultyEmail: 'arjun.menon@christuniversity.in' },
    ])
    .onConflictDoNothing();

  const dMinus6 = daysFromToday(-6);
  const dMinus5 = daysFromToday(-5);
  const dMinus2 = daysFromToday(-2);
  const dMinus1 = daysFromToday(-1);
  const dPlus2 = daysFromToday(2);
  const dPlus3 = daysFromToday(3);
  const dPlus6 = daysFromToday(6);
  const dPlus7 = daysFromToday(7);

  // Batch 1: DOCMUN 6.0 (READY_FOR_OFFICE with IPM 2604792)
  const [b1] = await db
    .insert(claimBatches)
    .values({
      batchCode: 'DOC-2026-0041',
      ipmApplicationNo: '2604792',
      clubId: docmun.id,
      eventName: 'DOCMUN 6.0',
      activityType: 'CO_CURRICULAR',
      purpose: 'Organizing committee, logistics, and technical desk duties for inter-collegiate Model UN conference.',
      additionalDetails: 'Covers committee room setup, registration desk, and closing plenary operations across Main Auditorium.',
      eventStartDate: dMinus6,
      eventEndDate: dMinus5,
      postDeadlineAt: new Date(computePostDeadlineIso(dMinus5)),
      inviteToken: 'docmun6-invite-2026',
      inviteOpen: false,
      status: 'READY_FOR_OFFICE',
      submittedByEmail: 'docmun.lead@christuniversity.in',
      l1PreApprovedBy: 'meera.nair@christuniversity.in',
      l1PreApprovedAt: new Date(Date.now() - 8 * 86400000),
      l2PreApprovedBy: 'anusha.iyer@christuniversity.in',
      l2PreApprovedAt: new Date(Date.now() - 7.5 * 86400000),
      postVerifiedBy: 'meera.nair@christuniversity.in',
      postVerifiedAt: new Date(Date.now() - 2 * 86400000),
      lastComment: 'No-show removed post-event. Ready for KnowledgePro entry.',
    })
    .onConflictDoNothing()
    .returning();

  if (b1) {
    const b1Rows = await db
      .insert(claimEntries)
      .values([
        {
          batchId: b1.id,
          regNo: '2411205',
          studentName: 'Aarav Patel',
          studentEmail: 'aarav.patel@christuniversity.in',
          className: '4BCOMAFA',
          roleInEvent: 'Organizing Committee',
          claimDate: dMinus6,
          periods: ['Period9_45AM', 'Period10_45AM', 'Period11_45AM', 'Period12_45PM'],
          attendanceWithoutClaims: '82.40',
          attendanceWithClaims: '86.10',
          isBelow75Flag: false,
          entryStatus: 'VERIFIED_FINAL',
          inPreApprovalSnapshot: true,
          preApprovedPeriods: ['Period9_45AM', 'Period10_45AM', 'Period11_45AM', 'Period12_45PM'],
        },
        {
          batchId: b1.id,
          regNo: '2411318',
          studentName: 'Diya Subramanian',
          studentEmail: 'diya.subramanian@christuniversity.in',
          className: '4BCOMH',
          roleInEvent: 'Logistics',
          claimDate: dMinus6,
          periods: ['Period7AM', 'Period8AM', 'Period9AM'],
          attendanceWithoutClaims: '71.50',
          attendanceWithClaims: '75.80',
          isBelow75Flag: true,
          entryStatus: 'VERIFIED_FINAL',
          inPreApprovalSnapshot: true,
          preApprovedPeriods: ['Period7AM', 'Period8AM', 'Period9AM'],
        },
        {
          batchId: b1.id,
          regNo: '2411402',
          studentName: 'Siddharth Rao',
          studentEmail: 'siddharth.rao@christuniversity.in',
          className: '4BCOMF&A',
          roleInEvent: 'Technical Desk',
          claimDate: dMinus5,
          periods: ['Period9_45AM', 'Period10_45AM', 'Period11_45AM', 'Period1_45PM'],
          attendanceWithoutClaims: '88.00',
          attendanceWithClaims: '91.20',
          isBelow75Flag: false,
          entryStatus: 'VERIFIED_FINAL',
          inPreApprovalSnapshot: true,
          preApprovedPeriods: ['Period9_45AM', 'Period10_45AM', 'Period11_45AM', 'Period1_45PM'],
        },
        {
          batchId: b1.id,
          regNo: '2411519',
          studentName: 'Tanvi Deshmukh',
          studentEmail: 'tanvi.deshmukh@christuniversity.in',
          className: '2BCOMAFA',
          roleInEvent: 'Hospitality',
          claimDate: dMinus6,
          periods: ['Period9_45AM', 'Period10_45AM'],
          attendanceWithoutClaims: '79.30',
          attendanceWithClaims: '81.90',
          isBelow75Flag: false,
          entryStatus: 'REMOVED_POST_EVENT',
          inPreApprovalSnapshot: true,
          preApprovedPeriods: ['Period9_45AM', 'Period10_45AM'],
          exclusionReason: 'Marked no-show on Day 1 morning shift',
        },
      ])
      .returning();

    const mapped = b1Rows.map(mapEntryRow);
    const preHash = computeCanonicalRosterHash(
      mapped.map((e) => ({ ...e, entryStatus: 'PRE_APPROVED' })),
      'PRE'
    );
    const finalHash = computeCanonicalRosterHash(mapped, 'FINAL');

    await db
      .update(claimBatches)
      .set({ preApprovalHash: preHash, finalApprovalHash: finalHash })
      .where(eq(claimBatches.id, b1.id));

    await db.insert(approvalAuditLogs).values([
      {
        batchId: b1.id,
        actorEmail: 'meera.nair@christuniversity.in',
        actorRole: 'FACULTY_COORDINATOR',
        action: 'L1_PRE_APPROVE',
        fromStatus: 'PENDING_L1_PRE',
        toStatus: 'PENDING_L2_PRE',
        comment: 'Verified organizing team list.',
      },
      {
        batchId: b1.id,
        actorEmail: 'anusha.iyer@christuniversity.in',
        actorRole: 'ASSOCIATE_HOD',
        action: 'L2_PRE_APPROVE',
        fromStatus: 'PENDING_L2_PRE',
        toStatus: 'PRE_APPROVED',
        comment: 'Approved including flagged logistics volunteer (71.5%).',
        rosterHash: preHash,
      },
      {
        batchId: b1.id,
        actorEmail: 'meera.nair@christuniversity.in',
        actorRole: 'FACULTY_COORDINATOR',
        action: 'L1_POST_VERIFY',
        fromStatus: 'PENDING_L1_POST',
        toStatus: 'READY_FOR_OFFICE',
        comment: '1 no-show removed; no additions detected.',
        rosterHash: finalHash,
      },
    ]);
  }

  // Batch 2: DoC Analytica Data Summit (PENDING_L1_PRE)
  const [b2] = await db
    .insert(claimBatches)
    .values({
      batchCode: 'DOC-2026-0042',
      clubId: analytica.id,
      eventName: 'DoC Analytica Data Summit',
      activityType: 'DEPARTMENTAL_ACTIVITIES',
      purpose: 'Student organizing team managing analytics workshops, speaker coordination, and lab facilitation.',
      additionalDetails: 'Two volunteers flagged below 75% physical attendance for explicit Faculty & Associate HoD review.',
      eventStartDate: dPlus2,
      eventEndDate: dPlus3,
      postDeadlineAt: new Date(computePostDeadlineIso(dPlus3)),
      inviteToken: 'analytica-summit-2026',
      inviteOpen: true,
      status: 'PENDING_L1_PRE',
      submittedByEmail: 'analytica.lead@christuniversity.in',
      lastComment: 'Submitted for first-to-approve L1 faculty sign-off.',
    })
    .onConflictDoNothing()
    .returning();

  if (b2) {
    await db.insert(claimEntries).values([
      {
        batchId: b2.id,
        regNo: '2411205',
        studentName: 'Aarav Patel',
        studentEmail: 'aarav.patel@christuniversity.in',
        className: '4BCOMAFA',
        roleInEvent: 'Technical Desk',
        claimDate: dPlus2,
        periods: ['Period9_45AM', 'Period10_45AM', 'Period11_45AM'],
        attendanceWithoutClaims: '82.40',
        attendanceWithClaims: '85.00',
        isBelow75Flag: false,
        entryStatus: 'PRE_SUBMITTED',
      },
      {
        batchId: b2.id,
        regNo: '2412041',
        studentName: 'Ananya Iyer',
        studentEmail: 'ananya.iyer@christuniversity.in',
        className: '4BCOMA',
        roleInEvent: 'Organizing Committee',
        claimDate: dPlus2,
        periods: ['Period7AM', 'Period8AM', 'Period9AM', 'Period10AM'],
        attendanceWithoutClaims: '72.10',
        attendanceWithClaims: '76.40',
        isBelow75Flag: true,
        entryStatus: 'PRE_SUBMITTED',
      },
      {
        batchId: b2.id,
        regNo: '2412188',
        studentName: 'Vikramaditya Shetty',
        studentEmail: 'vikram.shetty@christuniversity.in',
        className: '2BCOMB',
        roleInEvent: 'Media & Design',
        claimDate: dPlus3,
        periods: ['Period9_45AM', 'Period10_45AM', 'Period11_45AM', 'Period12_45PM'],
        attendanceWithoutClaims: '69.80',
        attendanceWithClaims: '74.20',
        isBelow75Flag: true,
        entryStatus: 'PRE_SUBMITTED',
      },
    ]);
    await db.insert(approvalAuditLogs).values({
      batchId: b2.id,
      actorEmail: 'analytica.lead@christuniversity.in',
      actorRole: 'CLUB_LEAD',
      action: 'SUBMIT_PRE',
      fromStatus: 'DRAFT',
      toStatus: 'PENDING_L1_PRE',
      comment: 'Submitted roster with 2 students below 75% physical attendance.',
    });
  }

  // Batch 3: CUCA Finance Colloquium (PRE_APPROVED)
  const [b3] = await db
    .insert(claimBatches)
    .values({
      batchCode: 'DOC-2026-0043',
      clubId: cuca.id,
      eventName: 'CUCA Finance Colloquium',
      activityType: 'DEPARTMENTAL_ACTIVITIES',
      purpose: 'Event hospitality, stage management, and registration support for panel discussion with CFO guests.',
      eventStartDate: dMinus2,
      eventEndDate: dMinus1,
      postDeadlineAt: new Date(computePostDeadlineIso(dMinus1)),
      inviteToken: 'cuca-colloquium-2026',
      inviteOpen: false,
      status: 'PRE_APPROVED',
      submittedByEmail: 'cuca.lead@christuniversity.in',
      l1PreApprovedBy: 'arjun.menon@christuniversity.in',
      l1PreApprovedAt: new Date(Date.now() - 4 * 86400000),
      l2PreApprovedBy: 'anusha.iyer@christuniversity.in',
      l2PreApprovedAt: new Date(Date.now() - 3.5 * 86400000),
      lastComment: 'Pre-approval sealed. Gate pass live for class exemptions.',
    })
    .onConflictDoNothing()
    .returning();

  if (b3) {
    const b3Rows = await db
      .insert(claimEntries)
      .values([
        {
          batchId: b3.id,
          regNo: '2411205',
          studentName: 'Aarav Patel',
          studentEmail: 'aarav.patel@christuniversity.in',
          className: '4BCOMAFA',
          roleInEvent: 'Volunteer',
          claimDate: dMinus2,
          periods: ['Period9_45AM', 'Period10_45AM', 'Period11_45AM'],
          attendanceWithoutClaims: '82.40',
          attendanceWithClaims: '84.90',
          isBelow75Flag: false,
          entryStatus: 'PRE_APPROVED',
          inPreApprovalSnapshot: true,
          preApprovedPeriods: ['Period9_45AM', 'Period10_45AM', 'Period11_45AM'],
        },
        {
          batchId: b3.id,
          regNo: '2413012',
          studentName: 'Rohan Matthew',
          studentEmail: 'rohan.matthew@christuniversity.in',
          className: '4BCOMH',
          roleInEvent: 'Logistics',
          claimDate: dMinus1,
          periods: ['Period7AM', 'Period8AM', 'Period9AM'],
          attendanceWithoutClaims: '86.20',
          attendanceWithClaims: '88.50',
          isBelow75Flag: false,
          entryStatus: 'PRE_APPROVED',
          inPreApprovalSnapshot: true,
          preApprovedPeriods: ['Period7AM', 'Period8AM', 'Period9AM'],
        },
      ])
      .returning();

    const preHash = computeCanonicalRosterHash(b3Rows.map(mapEntryRow), 'PRE');
    await db
      .update(claimBatches)
      .set({ preApprovalHash: preHash })
      .where(eq(claimBatches.id, b3.id));
  }

  // Batch 4: Open Draft Self-Entry
  await db
    .insert(claimBatches)
    .values({
      batchCode: 'DOC-2026-0044',
      clubId: analytica.id,
      eventName: 'Analytica Caseathon 2026',
      activityType: 'CO_CURRICULAR',
      purpose: 'Volunteer roster collection for undergraduate case study competition preliminary rounds.',
      eventStartDate: dPlus6,
      eventEndDate: dPlus7,
      postDeadlineAt: new Date(computePostDeadlineIso(dPlus7)),
      inviteToken: 'analytica-caseathon-open',
      inviteOpen: true,
      status: 'DRAFT',
      submittedByEmail: 'analytica.lead@christuniversity.in',
    })
    .onConflictDoNothing();
}

export async function getOrCreateFirebaseUser(
  uid: string,
  email: string,
  fullName?: string
) {
  try {
    const normalized = email.trim().toLowerCase();
    const derivedName =
      fullName && fullName.trim().length >= 2
        ? fullName.trim()
        : normalized
            .split('@')[0]
            .split(/[._-]+/)
            .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
            .join(' ');

    const result = await db
      .insert(users)
      .values({ uid, email: normalized, fullName: derivedName })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email: normalized, fullName: derivedName, updatedAt: new Date() },
      })
      .returning();
    return result[0];
  } catch (err) {
    throw wrapDbError('getOrCreateFirebaseUser', err);
  }
}

export interface ResolvedAuthAccount {
  user: SessionUser;
  isAllowlisted: boolean;
  isRevoked: boolean;
}

export async function resolveAuthAccount(
  email: string,
  fallbackName?: string
): Promise<ResolvedAuthAccount> {
  try {
    const normalized = email.trim().toLowerCase();
    const [roleRecord] = await db
      .select()
      .from(usersRoles)
      .where(eq(usersRoles.email, normalized))
      .limit(1);

    if (roleRecord && !roleRecord.isActive) {
      return {
        user: {
          email: roleRecord.email,
          fullName: roleRecord.fullName,
          role: roleRecord.role,
          clubId: roleRecord.clubId,
          assignedClubIds: [],
        },
        isAllowlisted: true,
        isRevoked: true,
      };
    }

    const mappedClubs = await db
      .select({ clubId: clubFacultyMap.clubId })
      .from(clubFacultyMap)
      .where(and(eq(clubFacultyMap.facultyEmail, normalized), eq(clubFacultyMap.isActive, true)));

    if (roleRecord) {
      return {
        user: {
          email: roleRecord.email,
          fullName: roleRecord.fullName,
          role: roleRecord.role,
          clubId: roleRecord.clubId,
          assignedClubIds: mappedClubs.map((m) => m.clubId),
        },
        isAllowlisted: true,
        isRevoked: false,
      };
    }

    return {
      user: {
        email: normalized,
        fullName: fallbackName || normalized.split('@')[0],
        role: 'STUDENT',
        clubId: null,
        assignedClubIds: [],
      },
      isAllowlisted: false,
      isRevoked: false,
    };
  } catch (err) {
    throw wrapDbError('resolveAuthAccount', err);
  }
}

export async function resolveSessionUser(
  email: string,
  fallbackName?: string
): Promise<SessionUser> {
  const resolved = await resolveAuthAccount(email, fallbackName);
  return resolved.user;
}

export async function findBatchByIdOrCode(idOrCode: string) {
  try {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrCode);
    const [row] = await db
      .select()
      .from(claimBatches)
      .where(
        isUuid
          ? eq(claimBatches.id, idOrCode)
          : eq(claimBatches.batchCode, idOrCode.trim().toUpperCase())
      )
      .limit(1);
    return row ?? null;
  } catch (err) {
    throw wrapDbError('findBatchByIdOrCode', err);
  }
}

export async function canViewBatch(user: SessionUser, batch: ClaimBatch): Promise<boolean> {
  if (user.role === 'ASSOCIATE_HOD' || user.role === 'DOC_OFFICE_ADMIN') return true;
  if (user.role === 'FACULTY_COORDINATOR') return user.assignedClubIds.includes(batch.clubId);
  if (user.role === 'CLUB_LEAD') {
    return user.clubId === batch.clubId || batch.submittedByEmail.toLowerCase() === user.email;
  }
  const [match] = await db
    .select({ id: claimEntries.id })
    .from(claimEntries)
    .where(
      and(eq(claimEntries.batchId, batch.id), eq(claimEntries.studentEmail, user.email))
    )
    .limit(1);
  return Boolean(match);
}

export async function appendAuditLog(params: {
  batchId: string;
  actorEmail: string;
  actorRole: UserRole;
  action: string;
  fromStatus: BatchStatus | null;
  toStatus: BatchStatus | null;
  comment?: string | null;
  rosterHash?: string | null;
}): Promise<AuditLog> {
  try {
    const [inserted] = await db
      .insert(approvalAuditLogs)
      .values({
        batchId: params.batchId,
        actorEmail: params.actorEmail,
        actorRole: params.actorRole,
        action: params.action,
        fromStatus: params.fromStatus,
        toStatus: params.toStatus,
        comment: params.comment ?? null,
        rosterHash: params.rosterHash ?? null,
      })
      .returning();
    return mapAuditRow(inserted);
  } catch (err) {
    throw wrapDbError('appendAuditLog', err);
  }
}

export async function detectOverlaps(batchId: string): Promise<OverlapWarning[]> {
  try {
    const targetRows = await db
      .select()
      .from(claimEntries)
      .where(
        and(
          eq(claimEntries.batchId, batchId),
          ne(claimEntries.entryStatus, 'REMOVED_BY_APPROVER'),
          ne(claimEntries.entryStatus, 'REMOVED_POST_EVENT')
        )
      );
    if (targetRows.length === 0) return [];

    const regNos = Array.from(new Set(targetRows.map((r) => r.regNo)));
    const otherRows = await db
      .select({
        regNo: claimEntries.regNo,
        claimDate: claimEntries.claimDate,
        periods: claimEntries.periods,
        entryStatus: claimEntries.entryStatus,
        batchCode: claimBatches.batchCode,
        eventName: claimBatches.eventName,
        batchStatus: claimBatches.status,
      })
      .from(claimEntries)
      .innerJoin(claimBatches, eq(claimEntries.batchId, claimBatches.id))
      .where(
        and(
          ne(claimEntries.batchId, batchId),
          inArray(claimEntries.regNo, regNos),
          ne(claimEntries.entryStatus, 'REMOVED_BY_APPROVER'),
          ne(claimEntries.entryStatus, 'REMOVED_POST_EVENT'),
          ne(claimBatches.status, 'REJECTED'),
          ne(claimBatches.status, 'DRAFT')
        )
      );

    const warnings: OverlapWarning[] = [];
    for (const te of targetRows) {
      for (const other of otherRows) {
        if (other.regNo === te.regNo && other.claimDate === te.claimDate) {
          const shared = te.periods.filter((p) => other.periods.includes(p));
          if (shared.length > 0) {
            warnings.push({
              entryId: te.id,
              regNo: te.regNo,
              claimDate: te.claimDate,
              overlappingBatchCode: other.batchCode,
              overlappingEventName: other.eventName,
              overlappingPeriods: shared,
            });
          }
        }
      }
    }
    return warnings;
  } catch (err) {
    throw wrapDbError('detectOverlaps', err);
  }
}

export async function enrichBatchById(
  batchId: string,
  includeDetails = false
): Promise<EnrichedBatch | null> {
  try {
    const [row] = await db
      .select()
      .from(claimBatches)
      .where(eq(claimBatches.id, batchId))
      .limit(1);
    if (!row) return null;

    const batch = mapBatchRow(row);
    const [clubRow] = await db
      .select()
      .from(clubs)
      .where(eq(clubs.id, batch.clubId))
      .limit(1);

    const entryRows = await db
      .select()
      .from(claimEntries)
      .where(eq(claimEntries.batchId, batch.id))
      .orderBy(asc(claimEntries.claimDate), asc(claimEntries.className), asc(claimEntries.regNo));

    const entries = entryRows.map(mapEntryRow);
    const syncedSheetRows = await syncBatchDaySheets(batch.id);
    const daySheets = buildDaySheetsForEntries(syncedSheetRows, entries);

    const facRows = await db
      .select({
        email: clubFacultyMap.facultyEmail,
        fullName: usersRoles.fullName,
      })
      .from(clubFacultyMap)
      .innerJoin(usersRoles, eq(clubFacultyMap.facultyEmail, usersRoles.email))
      .where(and(eq(clubFacultyMap.clubId, batch.clubId), eq(clubFacultyMap.isActive, true)));

    const enriched: EnrichedBatch = {
      ...batch,
      clubName: clubRow?.name ?? 'Unknown Club',
      clubCode: clubRow?.code ?? 'DOC',
      metrics: computeBatchMetrics(entries),
      daySheets,
      facultyApprovers: facRows,
    };

    if (includeDetails) {
      enriched.entries = entries;
      const logRows = await db
        .select()
        .from(approvalAuditLogs)
        .where(eq(approvalAuditLogs.batchId, batch.id))
        .orderBy(desc(approvalAuditLogs.createdAt));
      enriched.auditLogs = logRows.map(mapAuditRow);
      enriched.overlaps = await detectOverlaps(batch.id);
    }

    return enriched;
  } catch (err) {
    throw wrapDbError('enrichBatchById', err);
  }
}

export async function listBatchesForUser(user: SessionUser): Promise<EnrichedBatch[]> {
  try {
    const allRows = await db
      .select()
      .from(claimBatches)
      .orderBy(desc(claimBatches.updatedAt));

    const clubList = await db.select().from(clubs);
    const clubMap = new Map(clubList.map((c) => [c.id, c]));

    const allEntries = await db.select().from(claimEntries);
    const entriesByBatch = new Map<string, ClaimEntry[]>();
    for (const r of allEntries) {
      const list = entriesByBatch.get(r.batchId) ?? [];
      list.push(mapEntryRow(r));
      entriesByBatch.set(r.batchId, list);
    }

    const allDaySheets = await db
      .select()
      .from(batchDaySheets)
      .orderBy(asc(batchDaySheets.claimDate));
    const sheetsByBatch = new Map<string, (typeof batchDaySheets.$inferSelect)[]>();
    for (const s of allDaySheets) {
      const list = sheetsByBatch.get(s.batchId) ?? [];
      list.push(s);
      sheetsByBatch.set(s.batchId, list);
    }

    const result: EnrichedBatch[] = [];
    for (const r of allRows) {
      const b = mapBatchRow(r);
      const bEntries = entriesByBatch.get(b.id) ?? [];

      const visible =
        user.role === 'ASSOCIATE_HOD' || user.role === 'DOC_OFFICE_ADMIN'
          ? true
          : user.role === 'FACULTY_COORDINATOR'
          ? user.assignedClubIds.includes(b.clubId)
          : user.role === 'CLUB_LEAD'
          ? user.clubId === b.clubId || b.submittedByEmail.toLowerCase() === user.email
          : bEntries.some((e) => e.studentEmail?.toLowerCase() === user.email);

      if (!visible) continue;
      const club = clubMap.get(b.clubId);
      const distinctDates = new Set(bEntries.map((e) => e.claimDate));
      let bSheetRows = sheetsByBatch.get(b.id) ?? [];
      if (distinctDates.size > bSheetRows.length) {
        bSheetRows = await syncBatchDaySheets(b.id);
      }
      result.push({
        ...b,
        clubName: club?.name ?? 'Unknown Club',
        clubCode: club?.code ?? 'DOC',
        metrics: computeBatchMetrics(bEntries),
        daySheets: buildDaySheetsForEntries(bSheetRows, bEntries),
      });
    }
    return result;
  } catch (err) {
    throw wrapDbError('listBatchesForUser', err);
  }
}

export async function generateBatchCode(): Promise<string> {
  const year = new Date().getUTCFullYear();
  const [{ cnt }] = await db
    .select({ cnt: sql<number>`count(*)::int` })
    .from(claimBatches);
  let seq = cnt + 41;
  while (true) {
    const candidate = `DOC-${year}-${String(seq).padStart(4, '0')}`;
    const [exists] = await db
      .select({ id: claimBatches.id })
      .from(claimBatches)
      .where(eq(claimBatches.batchCode, candidate))
      .limit(1);
    if (!exists) return candidate;
    seq += 1;
  }
}

export async function sweepExpiredBatches(): Promise<ClaimBatch[]> {
  try {
    const now = new Date();
    const expiredRows = await db
      .update(claimBatches)
      .set({ status: 'EXPIRED_LOCKED', updatedAt: now })
      .where(
        and(
          eq(claimBatches.status, 'PRE_APPROVED'),
          eq(claimBatches.lateOverrideGranted, false),
          sql`${claimBatches.postDeadlineAt} < ${now}`
        )
      )
      .returning();

    for (const row of expiredRows) {
      await appendAuditLog({
        batchId: row.id,
        actorEmail: 'system@christuniversity.in',
        actorRole: 'DOC_OFFICE_ADMIN',
        action: 'AUTO_EXPIRE',
        fromStatus: 'PRE_APPROVED',
        toStatus: 'EXPIRED_LOCKED',
        comment: 'Exceeded 72-hour post-event submission window.',
      });
    }

    return expiredRows.map(mapBatchRow);
  } catch (err) {
    throw wrapDbError('sweepExpiredBatches', err);
  }
}

export async function countActiveFacultyForClub(clubId: string): Promise<number> {
  const [{ cnt }] = await db
    .select({ cnt: sql<number>`count(*)::int` })
    .from(clubFacultyMap)
    .where(and(eq(clubFacultyMap.clubId, clubId), eq(clubFacultyMap.isActive, true)));
  return cnt;
}

export async function recordEmailLog(params: {
  batchId: string | null;
  recipients: string[];
  subject: string;
  bodyPreview: string;
  mode: 'RESEND' | 'DEV_LOG';
}): Promise<EmailLog> {
  const [inserted] = await db
    .insert(emailLogs)
    .values({
      batchId: params.batchId,
      recipients: params.recipients,
      subject: params.subject,
      bodyPreview: params.bodyPreview,
      mode: params.mode,
    })
    .returning();
  return mapEmailRow(inserted);
}
