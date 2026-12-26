import crypto from 'crypto';
import path from 'path';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import Papa from 'papaparse';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  ALL_PERIODS,
  CHRIST_EMAIL_REGEX,
  christEmailSchema,
  computePostDeadlineIso,
  createBatchSchema,
  entryInputSchema,
  enumerateDates,
  formatDateDDMMYYYY,
  ipmApplicationNoSchema,
  normalizeClassCode,
  parseDateFlexible,
  teamJoinSubmissionSchema,
  toTitleCase,
} from './src/lib/validation.ts';
import type { PublicVerifyResponse } from './src/lib/types.ts';
import { db } from './src/db/index.ts';
import {
  approvalAuditLogs,
  batchDaySheets,
  claimBatches,
  claimEntries,
  clubFacultyMap,
  clubs,
  emailLogs,
  usersRoles,
} from './src/db/schema.ts';
import {
  appendAuditLog,
  buildDaySheetsForEntries,
  canViewBatch,
  computeCanonicalRosterHash,
  countActiveFacultyForClub,
  enrichBatchById,
  ensureSeeded,
  findBatchByIdOrCode,
  generateBatchCode,
  listBatchesForUser,
  mapBatchRow,
  mapEmailRow,
  mapEntryRow,
  mapUserRoleRow,
  sweepExpiredBatches,
  syncBatchDaySheets,
} from './src/db/portal.ts';
import { requireAuth, requireChristAccount, requireRoles } from './src/middleware/auth.ts';
import { sendPortalEmail } from './server/email.ts';
import {
  MultipleDatesError,
  buildExcelWorkbookBuffer,
  buildPdfBuffer,
  type PdfExportType,
} from './server/exports.ts';

dotenv.config();

function getBaseUrl(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured) && !configured.includes('MY_APP_URL')) {
    return configured.replace(/\/$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

function sanitizeFilename(input: string): string {
  return input.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 60) || 'DoC_Claims';
}

function extractPgCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'code' in error) {
    return String((error as { code?: unknown }).code);
  }
  if (
    error &&
    typeof error === 'object' &&
    'cause' in error &&
    error.cause &&
    typeof error.cause === 'object' &&
    'code' in error.cause
  ) {
    return String((error.cause as { code?: unknown }).code);
  }
  return undefined;
}

function handleRouteError(res: Response, error: unknown, fallback: string): void {
  if (error instanceof MultipleDatesError) {
    res.status(400).json({
      error: error.message,
      code: error.code,
      dates: error.dates,
    });
    return;
  }
  console.error(fallback, error);
  const msg = error instanceof Error ? error.message : fallback;
  res.status(500).json({ error: msg });
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // --- AUTH ---
  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // Identity verification strictly for /join/[inviteToken] — allows ANY verified @christuniversity.in student
  app.get('/api/auth/christ-identity', requireChristAccount, (req, res) => {
    res.json({ user: req.user });
  });

  // --- PUBLIC QR VERIFICATION (NO AUTH, ATTENDANCE % MASKED!) ---
  app.get('/api/public/verify/:batchCode', async (req, res) => {
    try {
      await ensureSeeded();
      await sweepExpiredBatches();
      const row = await findBatchByIdOrCode(String(req.params.batchCode || ''));
      if (!row) {
        res.status(404).json({ error: 'No claim batch matches this verification code.' });
        return;
      }
      const batch = mapBatchRow(row);
      const [club] = await db.select().from(clubs).where(eq(clubs.id, batch.clubId)).limit(1);
      const allUsers = await db.select().from(usersRoles);
      const findName = (email: string | null) =>
        email ? allUsers.find((u) => u.email === email)?.fullName ?? email : null;

      const entryRows = await db
        .select({
          regNo: claimEntries.regNo,
          studentName: claimEntries.studentName,
          className: claimEntries.className,
          roleInEvent: claimEntries.roleInEvent,
          claimDate: claimEntries.claimDate,
          periods: claimEntries.periods,
          entryStatus: claimEntries.entryStatus,
        })
        .from(claimEntries)
        .where(eq(claimEntries.batchId, batch.id))
        .orderBy(asc(claimEntries.claimDate), asc(claimEntries.regNo));

      const syncedSheets = await syncBatchDaySheets(batch.id);
      const activeByDate = new Map<string, number>();
      for (const e of entryRows) {
        if (e.entryStatus !== 'REMOVED_BY_APPROVER' && e.entryStatus !== 'REMOVED_POST_EVENT') {
          activeByDate.set(e.claimDate, (activeByDate.get(e.claimDate) ?? 0) + 1);
        }
      }

      const payload: PublicVerifyResponse = {
        batchCode: batch.batchCode,
        eventName: batch.eventName,
        clubName: club?.name ?? 'DoC Club',
        clubCode: club?.code ?? 'DOC',
        activityType: batch.activityType,
        purpose: batch.purpose,
        eventStartDate: batch.eventStartDate,
        eventEndDate: batch.eventEndDate,
        ipmApplicationNo: batch.ipmApplicationNo,
        status: batch.status,
        isSealed: Boolean(batch.preApprovalHash),
        isFinalSealed: Boolean(batch.finalApprovalHash),
        l1PreApprovedBy: batch.l1PreApprovedBy,
        l1PreApprovedName: findName(batch.l1PreApprovedBy),
        l1PreApprovedAt: batch.l1PreApprovedAt,
        l2PreApprovedBy: batch.l2PreApprovedBy,
        l2PreApprovedName: findName(batch.l2PreApprovedBy),
        l2PreApprovedAt: batch.l2PreApprovedAt,
        postVerifiedBy: batch.postVerifiedBy,
        postVerifiedName: findName(batch.postVerifiedBy),
        postVerifiedAt: batch.postVerifiedAt,
        kpEnteredBy: batch.kpEnteredBy,
        kpEnteredName: findName(batch.kpEnteredBy),
        kpEnteredAt: batch.kpEnteredAt,
        daySheets: syncedSheets.map((s) => ({
          claimDate: s.claimDate,
          sheetCode: s.sheetCode,
          ipmApplicationNo: s.ipmApplicationNo,
          kpEnteredAt: s.kpEnteredAt ? s.kpEnteredAt.toISOString() : null,
          activeRows: activeByDate.get(s.claimDate) ?? 0,
        })),
        entries: entryRows,
      };
      res.json(payload);
    } catch (error) {
      handleRouteError(res, error, 'Public verification query failed');
    }
  });

  // --- VOLUNTEER TEAM INVITE INFO & MULTI-ROW SUBMISSION ---
  app.get('/api/join/:token', async (req, res) => {
    try {
      await ensureSeeded();
      const [batch] = await db
        .select()
        .from(claimBatches)
        .where(eq(claimBatches.inviteToken, req.params.token))
        .limit(1);
      if (!batch) {
        res.status(404).json({ error: 'This invite link is invalid or has expired.' });
        return;
      }
      const [club] = await db.select().from(clubs).where(eq(clubs.id, batch.clubId)).limit(1);
      const existingRows = await db
        .select({
          regNo: claimEntries.regNo,
          claimDate: claimEntries.claimDate,
        })
        .from(claimEntries)
        .where(eq(claimEntries.batchId, batch.id));

      const sheetRows = await db
        .select({
          claimDate: batchDaySheets.claimDate,
          sheetCode: batchDaySheets.sheetCode,
          ipmApplicationNo: batchDaySheets.ipmApplicationNo,
        })
        .from(batchDaySheets)
        .where(eq(batchDaySheets.batchId, batch.id))
        .orderBy(asc(batchDaySheets.claimDate));

      const uniqueStudents = new Set(existingRows.map((r) => r.regNo)).size;
      const editableStatus = batch.status === 'DRAFT' || batch.status === 'CHANGES_REQUESTED_PRE';

      res.json({
        batchId: batch.id,
        batchCode: batch.batchCode,
        eventName: batch.eventName,
        clubName: club?.name ?? 'DoC Club',
        activityType: batch.activityType,
        eventStartDate: batch.eventStartDate,
        eventEndDate: batch.eventEndDate,
        allowedDates: enumerateDates(batch.eventStartDate, batch.eventEndDate),
        daySheets: sheetRows,
        inviteOpen: batch.inviteOpen && editableStatus,
        status: batch.status,
        submittedCount: uniqueStudents,
        existingKeys: existingRows.map((r) => `${r.regNo}|${r.claimDate}`),
      });
    } catch (error) {
      handleRouteError(res, error, 'Failed to load invite details');
    }
  });

  app.post('/api/join/:token', requireChristAccount, async (req, res) => {
    try {
      const user = req.user!;
      if (!CHRIST_EMAIL_REGEX.test(user.email)) {
        res.status(403).json({
          error: `Only verified @christuniversity.in accounts can submit team rosters. Current account: ${user.email}`,
          code: 'DOMAIN_RESTRICTED',
        });
        return;
      }

      const [batch] = await db
        .select()
        .from(claimBatches)
        .where(eq(claimBatches.inviteToken, req.params.token))
        .limit(1);
      if (!batch) {
        res.status(404).json({ error: 'Invalid invite link.' });
        return;
      }
      const editableStatus = batch.status === 'DRAFT' || batch.status === 'CHANGES_REQUESTED_PRE';
      if (!batch.inviteOpen || !editableStatus) {
        res.status(409).json({
          error: 'Team submissions are currently closed for this batch (must be open and in DRAFT or CHANGES_REQUESTED_PRE).',
          code: 'INVITE_CLOSED',
        });
        return;
      }

      const parsed = teamJoinSubmissionSchema.safeParse(req.body);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        const rowMatch = typeof firstIssue?.path?.[1] === 'number' ? firstIssue.path[1] : undefined;
        res.status(400).json({
          error:
            rowMatch !== undefined
              ? `Row ${rowMatch + 1}: ${firstIssue.message}`
              : firstIssue?.message || 'Invalid team submission.',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues.map((issue) => ({
            rowIndex: typeof issue.path[1] === 'number' ? issue.path[1] : null,
            path: issue.path.join('.'),
            message: issue.message,
          })),
        });
        return;
      }

      const allowedDates = new Set(enumerateDates(batch.eventStartDate, batch.eventEndDate));
      type FlattenedRow = {
        rowIndex: number;
        regNo: string;
        studentName: string;
        studentEmail: string | null;
        className: string;
        roleInEvent: string;
        claimDate: string;
        periods: string[];
        attendanceWithoutClaims: number;
        attendanceWithClaims: number;
      };

      const flattened: FlattenedRow[] = [];
      const payloadSeen = new Map<string, number>();
      const payloadConflicts: {
        rowIndex: number;
        regNo: string;
        claimDate: string;
        reason: string;
      }[] = [];

      parsed.data.entries.forEach((member, rowIndex) => {
        const normalizedRegNo = member.regNo.trim();
        const normalizedStudentEmail =
          member.studentEmail && member.studentEmail.trim().length > 0
            ? member.studentEmail.trim().toLowerCase()
            : null;
        const normalizedName = toTitleCase(member.studentName);
        const normalizedClass = normalizeClassCode(member.className);
        const seenDatesForMember = new Set<string>();

        for (const sel of member.dateSelections) {
          if (!allowedDates.has(sel.claimDate)) {
            payloadConflicts.push({
              rowIndex,
              regNo: normalizedRegNo,
              claimDate: sel.claimDate,
              reason: `Date ${sel.claimDate} is outside the event range (${batch.eventStartDate} to ${batch.eventEndDate}).`,
            });
            continue;
          }
          if (seenDatesForMember.has(sel.claimDate)) {
            payloadConflicts.push({
              rowIndex,
              regNo: normalizedRegNo,
              claimDate: sel.claimDate,
              reason: `Duplicate date ${sel.claimDate} selected inside Row ${rowIndex + 1}.`,
            });
            continue;
          }
          seenDatesForMember.add(sel.claimDate);

          const key = `${normalizedRegNo}|${sel.claimDate}`;
          if (payloadSeen.has(key)) {
            const prevIdx = payloadSeen.get(key)!;
            payloadConflicts.push({
              rowIndex,
              regNo: normalizedRegNo,
              claimDate: sel.claimDate,
              reason: `Duplicate (${normalizedRegNo}, ${sel.claimDate}) in submission — also entered in Row ${prevIdx + 1}.`,
            });
            continue;
          }
          payloadSeen.set(key, rowIndex);

          flattened.push({
            rowIndex,
            regNo: normalizedRegNo,
            studentName: normalizedName,
            studentEmail: normalizedStudentEmail,
            className: normalizedClass,
            roleInEvent: member.roleInEvent,
            claimDate: sel.claimDate,
            periods: sel.periods,
            attendanceWithoutClaims: member.attendanceWithoutClaims,
            attendanceWithClaims: member.attendanceWithClaims,
          });
        }
      });

      if (payloadConflicts.length > 0) {
        const first = payloadConflicts[0];
        res.status(400).json({
          error: `Row ${first.rowIndex + 1} (${first.regNo}): ${first.reason}`,
          code: 'DUPLICATE_IN_PAYLOAD',
          conflicts: payloadConflicts,
        });
        return;
      }

      if (flattened.length === 0) {
        res.status(400).json({
          error: 'No student-date rows to submit. Select at least one date and period.',
          code: 'EMPTY_SUBMISSION',
        });
        return;
      }

      const now = new Date();
      // Atomic single PostgreSQL transaction: all-or-nothing insert with row-level 409 conflict reporting
      const txResult = await db.transaction(async (tx) => {
        const existingRows = await tx
          .select({
            regNo: claimEntries.regNo,
            claimDate: claimEntries.claimDate,
          })
          .from(claimEntries)
          .where(eq(claimEntries.batchId, batch.id));

        const existingKeySet = new Set(existingRows.map((r) => `${r.regNo}|${r.claimDate}`));
        const dbConflicts = flattened
          .filter((row) => existingKeySet.has(`${row.regNo}|${row.claimDate}`))
          .map((row) => ({
            rowIndex: row.rowIndex,
            regNo: row.regNo,
            claimDate: row.claimDate,
            reason: `Reg No ${row.regNo} is already submitted for ${row.claimDate} in this batch.`,
          }));

        if (dbConflicts.length > 0) {
          return { conflict: true as const, conflicts: dbConflicts };
        }

        const inserted = await tx
          .insert(claimEntries)
          .values(
            flattened.map((row) => ({
              batchId: batch.id,
              regNo: row.regNo,
              studentName: row.studentName,
              studentEmail: row.studentEmail,
              // Always sourced from authenticated @christuniversity.in identity, never from client body
              submittedByEmail: user.email.trim().toLowerCase(),
              className: row.className,
              roleInEvent: row.roleInEvent,
              claimDate: row.claimDate,
              periods: row.periods,
              attendanceWithoutClaims: row.attendanceWithoutClaims.toFixed(2),
              attendanceWithClaims: row.attendanceWithClaims.toFixed(2),
              isBelow75Flag: row.attendanceWithoutClaims < 75,
              entryStatus: 'PRE_SUBMITTED' as const,
              updatedAt: now,
            }))
          )
          .returning();

        await tx
          .update(claimBatches)
          .set({ updatedAt: now })
          .where(eq(claimBatches.id, batch.id));

        return { conflict: false as const, rows: inserted.map(mapEntryRow) };
      });

      if (txResult.conflict) {
        const first = txResult.conflicts[0];
        res.status(409).json({
          error: `Row ${first.rowIndex + 1} (${first.regNo}): ${first.reason} Remove or edit conflicting rows and resubmit.`,
          code: 'DUPLICATE_IN_BATCH',
          conflicts: txResult.conflicts,
        });
        return;
      }

      await syncBatchDaySheets(batch.id);
      const memberCount = new Set(txResult.rows.map((r) => r.regNo)).size;
      const flaggedBelow75Count = txResult.rows.filter((r) => r.isBelow75Flag).length;

      res.status(201).json({
        saved: txResult.rows.length,
        memberCount,
        flaggedBelow75Count,
        flaggedBelow75: flaggedBelow75Count > 0,
        submittedByEmail: user.email.trim().toLowerCase(),
        entries: txResult.rows,
      });
    } catch (error) {
      const pgCode =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code)
          : error &&
            typeof error === 'object' &&
            'cause' in error &&
            error.cause &&
            typeof error.cause === 'object' &&
            'code' in error.cause
          ? String((error.cause as { code?: unknown }).code)
          : undefined;
      if (pgCode === '23505') {
        res.status(409).json({
          error: 'One or more (Reg No, Date) entries were just submitted by someone else in this batch. Refresh and remove duplicates to continue.',
          code: 'DUPLICATE_IN_BATCH',
        });
        return;
      }
      handleRouteError(res, error, 'Team invite submission failed');
    }
  });

  // --- CLUBS & ADMIN SETTINGS ---
  app.get('/api/clubs', requireAuth, async (_req, res) => {
    try {
      const clubRows = await db.select().from(clubs).orderBy(asc(clubs.name));
      const mappings = await db
        .select({
          mapId: clubFacultyMap.id,
          clubId: clubFacultyMap.clubId,
          email: clubFacultyMap.facultyEmail,
          fullName: usersRoles.fullName,
        })
        .from(clubFacultyMap)
        .innerJoin(usersRoles, eq(clubFacultyMap.facultyEmail, usersRoles.email))
        .where(eq(clubFacultyMap.isActive, true));

      const result = clubRows.map((c) => {
        const faculty = mappings
          .filter((m) => m.clubId === c.id)
          .map((m) => ({ mapId: m.mapId, email: m.email, fullName: m.fullName }));
        return {
          id: c.id,
          code: c.code,
          name: c.name,
          isActive: c.isActive,
          createdAt: c.createdAt.toISOString(),
          activeFacultyCount: faculty.length,
          faculty,
        };
      });
      res.json({ clubs: result });
    } catch (error) {
      handleRouteError(res, error, 'Failed to list clubs');
    }
  });

  app.post(
    '/api/clubs',
    requireAuth,
    requireRoles('DOC_OFFICE_ADMIN', 'ASSOCIATE_HOD'),
    async (req, res) => {
      try {
        const parsed = z
          .object({
            code: z.string().trim().min(2).max(30),
            name: z.string().trim().min(2).max(80),
          })
          .safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid club details.' });
          return;
        }
        const normCode = parsed.data.code.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
        const [exists] = await db
          .select({ id: clubs.id })
          .from(clubs)
          .where(eq(clubs.code, normCode))
          .limit(1);
        if (exists) {
          res.status(409).json({ error: `Club code ${normCode} already exists.` });
          return;
        }
        const [created] = await db
          .insert(clubs)
          .values({ code: normCode, name: parsed.data.name, isActive: true })
          .returning();
        res.status(201).json({ club: { ...created, createdAt: created.createdAt.toISOString() } });
      } catch (error) {
        handleRouteError(res, error, 'Failed to create club');
      }
    }
  );

  app.patch(
    '/api/clubs/:id',
    requireAuth,
    requireRoles('DOC_OFFICE_ADMIN', 'ASSOCIATE_HOD'),
    async (req, res) => {
      try {
        const parsed = z
          .object({
            name: z.string().trim().min(2).max(80).optional(),
            isActive: z.boolean().optional(),
          })
          .safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid update payload.' });
          return;
        }
        const updates: Partial<typeof clubs.$inferInsert> = {};
        if (parsed.data.name !== undefined) updates.name = parsed.data.name;
        if (parsed.data.isActive !== undefined) updates.isActive = parsed.data.isActive;
        const [updated] = await db
          .update(clubs)
          .set(updates)
          .where(eq(clubs.id, req.params.id))
          .returning();
        if (!updated) {
          res.status(404).json({ error: 'Club not found.' });
          return;
        }
        res.json({ club: { ...updated, createdAt: updated.createdAt.toISOString() } });
      } catch (error) {
        handleRouteError(res, error, 'Failed to update club');
      }
    }
  );

  app.get(
    '/api/users-roles',
    requireAuth,
    requireRoles('DOC_OFFICE_ADMIN', 'ASSOCIATE_HOD'),
    async (_req, res) => {
      try {
        const rows = await db.select().from(usersRoles).orderBy(asc(usersRoles.email));
        res.json({ usersRoles: rows.map(mapUserRoleRow) });
      } catch (error) {
        handleRouteError(res, error, 'Failed to list allowlist');
      }
    }
  );

  app.post(
    '/api/users-roles',
    requireAuth,
    requireRoles('DOC_OFFICE_ADMIN', 'ASSOCIATE_HOD'),
    async (req, res) => {
      try {
        const parsed = z
          .object({
            email: christEmailSchema,
            fullName: z.string().trim().min(2).max(100),
            role: z.enum([
              'CLUB_LEAD',
              'FACULTY_COORDINATOR',
              'ASSOCIATE_HOD',
              'DOC_OFFICE_ADMIN',
            ]),
            clubId: z.string().nullable().optional(),
          })
          .safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user role.' });
          return;
        }
        if (parsed.data.role === 'CLUB_LEAD' && !parsed.data.clubId) {
          res.status(400).json({ error: 'A Club Lead must be mapped to a club.' });
          return;
        }
        const [saved] = await db
          .insert(usersRoles)
          .values({
            email: parsed.data.email,
            fullName: parsed.data.fullName,
            role: parsed.data.role,
            clubId: parsed.data.role === 'CLUB_LEAD' ? parsed.data.clubId ?? null : null,
            isActive: true,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: usersRoles.email,
            set: {
              fullName: parsed.data.fullName,
              role: parsed.data.role,
              clubId: parsed.data.role === 'CLUB_LEAD' ? parsed.data.clubId ?? null : null,
              isActive: true,
              updatedAt: new Date(),
            },
          })
          .returning();
        res.status(201).json({ record: mapUserRoleRow(saved) });
      } catch (error) {
        handleRouteError(res, error, 'Failed to save allowlist record');
      }
    }
  );

  app.post(
    '/api/club-faculty-map',
    requireAuth,
    requireRoles('DOC_OFFICE_ADMIN', 'ASSOCIATE_HOD'),
    async (req, res) => {
      try {
        const parsed = z
          .object({
            clubId: z.string().min(1),
            facultyEmail: christEmailSchema,
          })
          .safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid mapping.' });
          return;
        }
        const [fac] = await db
          .select()
          .from(usersRoles)
          .where(
            and(eq(usersRoles.email, parsed.data.facultyEmail), eq(usersRoles.isActive, true))
          )
          .limit(1);
        if (!fac || fac.role !== 'FACULTY_COORDINATOR') {
          res.status(400).json({
            error: 'Email must belong to an active FACULTY_COORDINATOR in the allowlist first.',
          });
          return;
        }
        const [existing] = await db
          .select()
          .from(clubFacultyMap)
          .where(
            and(
              eq(clubFacultyMap.clubId, parsed.data.clubId),
              eq(clubFacultyMap.facultyEmail, parsed.data.facultyEmail)
            )
          )
          .limit(1);
        if (existing?.isActive) {
          res.status(409).json({ error: 'This faculty coordinator is already assigned to this club.' });
          return;
        }
        const activeCount = await countActiveFacultyForClub(parsed.data.clubId);
        if (activeCount >= 3) {
          res.status(409).json({
            error: 'A club can have a maximum of 3 active Faculty Coordinators.',
          });
          return;
        }

        const [saved] = await db
          .insert(clubFacultyMap)
          .values({
            clubId: parsed.data.clubId,
            facultyEmail: parsed.data.facultyEmail,
            isActive: true,
          })
          .onConflictDoUpdate({
            target: [clubFacultyMap.clubId, clubFacultyMap.facultyEmail],
            set: { isActive: true },
          })
          .returning();

        res.status(201).json({ mapping: saved });
      } catch (error) {
        handleRouteError(res, error, 'Failed to map faculty coordinator');
      }
    }
  );

  app.delete(
    '/api/club-faculty-map/:id',
    requireAuth,
    requireRoles('DOC_OFFICE_ADMIN', 'ASSOCIATE_HOD'),
    async (req, res) => {
      try {
        await db
          .update(clubFacultyMap)
          .set({ isActive: false })
          .where(eq(clubFacultyMap.id, req.params.id));
        res.json({ ok: true });
      } catch (error) {
        handleRouteError(res, error, 'Failed to remove faculty mapping');
      }
    }
  );

  // --- BATCHES ---
  app.get('/api/batches', requireAuth, async (req, res) => {
    try {
      await sweepExpiredBatches();
      const batches = await listBatchesForUser(req.user!);
      res.json({ batches });
    } catch (error) {
      handleRouteError(res, error, 'Failed to load batches');
    }
  });

  app.post(
    '/api/batches',
    requireAuth,
    (req, res, next) => {
      if (req.user?.role !== 'CLUB_LEAD') {
        res.status(403).json({
          error: 'Only Club Leads can create new event claim batches.',
          code: 'FORBIDDEN',
        });
        return;
      }
      next();
    },
    async (req, res) => {
      try {
        const user = req.user!;
        const parsed = createBatchSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            error: parsed.error.issues[0]?.message || 'Invalid batch input.',
            code: 'VALIDATION_ERROR',
            issues: parsed.error.issues.map((issue) => ({
              path: issue.path.join('.'),
              message: issue.message,
            })),
          });
          return;
        }
        const targetClubId =
          user.role === 'CLUB_LEAD' && user.clubId ? user.clubId : parsed.data.clubId;
        const [club] = await db
          .select()
          .from(clubs)
          .where(and(eq(clubs.id, targetClubId), eq(clubs.isActive, true)))
          .limit(1);
        if (!club) {
          res.status(400).json({ error: 'Selected club is invalid or inactive.', code: 'VALIDATION_ERROR' });
          return;
        }

        const sortedDaySheets = [...parsed.data.daySheets].sort((a, b) =>
          a.claimDate.localeCompare(b.claimDate)
        );
        const requestedIpms = sortedDaySheets.map((ds) => ds.ipmApplicationNo);

        // Check global uniqueness across BOTH batch_day_sheets and claim_batches
        const existingSheetCollisions = await db
          .select({
            ipmApplicationNo: batchDaySheets.ipmApplicationNo,
            sheetCode: batchDaySheets.sheetCode,
            claimDate: batchDaySheets.claimDate,
          })
          .from(batchDaySheets)
          .where(inArray(batchDaySheets.ipmApplicationNo, requestedIpms));
        if (existingSheetCollisions.length > 0) {
          const hit = existingSheetCollisions[0];
          res.status(409).json({
            error: `Yellow Form Application No. ${hit.ipmApplicationNo} is already assigned to daily sheet ${hit.sheetCode} (${formatDateDDMMYYYY(hit.claimDate)}).`,
            code: 'DUPLICATE_IPM_APPLICATION_NO',
          });
          return;
        }

        const existingBatchCollisions = await db
          .select({
            ipmApplicationNo: claimBatches.ipmApplicationNo,
            batchCode: claimBatches.batchCode,
            eventName: claimBatches.eventName,
          })
          .from(claimBatches)
          .where(inArray(claimBatches.ipmApplicationNo, requestedIpms));
        if (existingBatchCollisions.length > 0) {
          const hit = existingBatchCollisions[0];
          res.status(409).json({
            error: `Yellow Form Application No. ${hit.ipmApplicationNo} is already assigned to batch ${hit.batchCode} (${hit.eventName}).`,
            code: 'DUPLICATE_IPM_APPLICATION_NO',
          });
          return;
        }

        const batchCode = await generateBatchCode();
        const inviteToken = crypto.randomBytes(10).toString('hex');
        const singleDayIpm =
          sortedDaySheets.length === 1 ? sortedDaySheets[0].ipmApplicationNo : null;

        // Single atomic PostgreSQL transaction: insert claim_batches + pre-create all batch_day_sheets + audit log
        const created = await db.transaction(async (tx) => {
          const [batchRow] = await tx
            .insert(claimBatches)
            .values({
              batchCode,
              ipmApplicationNo: singleDayIpm,
              clubId: club.id,
              eventName: parsed.data.eventName,
              activityType: parsed.data.activityType,
              purpose: parsed.data.purpose,
              additionalDetails: parsed.data.additionalDetails || null,
              eventStartDate: parsed.data.eventStartDate,
              eventEndDate: parsed.data.eventEndDate,
              postDeadlineAt: new Date(computePostDeadlineIso(parsed.data.eventEndDate)),
              inviteToken,
              inviteOpen: true,
              status: 'DRAFT',
              submittedByEmail: user.email,
            })
            .returning();

          await tx.insert(batchDaySheets).values(
            sortedDaySheets.map((ds, idx) => ({
              batchId: batchRow.id,
              claimDate: ds.claimDate,
              sheetCode: `${batchCode}-D${idx + 1}`,
              ipmApplicationNo: ds.ipmApplicationNo,
            }))
          );

          const ipmSummary = sortedDaySheets
            .map((ds, idx) => `${batchCode}-D${idx + 1} (${formatDateDDMMYYYY(ds.claimDate)}): ${ds.ipmApplicationNo}`)
            .join(', ');

          await tx.insert(approvalAuditLogs).values({
            batchId: batchRow.id,
            actorEmail: user.email,
            actorRole: user.role,
            action: 'CREATE_BATCH',
            fromStatus: null,
            toStatus: 'DRAFT',
            comment: `Created batch for ${batchRow.eventName} with pre-assigned Yellow Form Application Nos. [${ipmSummary}].`,
          });

          return batchRow;
        });

        const enriched = await enrichBatchById(created.id, true);
        res.status(201).json({ batch: enriched });
      } catch (error) {
        if (extractPgCode(error) === '23505') {
          res.status(409).json({
            error: 'One or more Yellow Form Application Nos. are already assigned to another claim sheet.',
            code: 'DUPLICATE_IPM_APPLICATION_NO',
          });
          return;
        }
        handleRouteError(res, error, 'Failed to create batch');
      }
    }
  );

  app.get('/api/batches/:id', requireAuth, async (req, res) => {
    try {
      await sweepExpiredBatches();
      const row = await findBatchByIdOrCode(req.params.id);
      if (!row) {
        res.status(404).json({ error: 'Batch not found.' });
        return;
      }
      const batch = mapBatchRow(row);
      if (!(await canViewBatch(req.user!, batch))) {
        res.status(403).json({ error: 'You do not have permission to view this batch.' });
        return;
      }
      const enriched = await enrichBatchById(batch.id, true);
      res.json({ batch: enriched });
    } catch (error) {
      handleRouteError(res, error, 'Failed to load batch');
    }
  });

  app.patch('/api/batches/:id', requireAuth, async (req, res) => {
    try {
      const user = req.user!;
      const row = await findBatchByIdOrCode(req.params.id);
      if (!row) {
        res.status(404).json({ error: 'Batch not found.' });
        return;
      }
      const canEditMeta =
        user.role === 'ASSOCIATE_HOD' ||
        user.role === 'DOC_OFFICE_ADMIN' ||
        (user.role === 'CLUB_LEAD' && user.clubId === row.clubId);
      if (!canEditMeta) {
        res.status(403).json({ error: 'Only the mapped Club Lead can update batch settings.' });
        return;
      }

      const parsed = z
        .object({
          inviteOpen: z.boolean().optional(),
          ipmApplicationNo: z.string().trim().optional().nullable(),
          purpose: z.string().trim().min(5).max(500).optional(),
          additionalDetails: z.string().trim().max(1000).optional().nullable(),
          eventStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          eventEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          daySheets: z
            .array(
              z.object({
                claimDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
                ipmApplicationNo: ipmApplicationNoSchema,
              })
            )
            .optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Invalid update.',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      const nextStart = parsed.data.eventStartDate ?? row.eventStartDate;
      const nextEnd = parsed.data.eventEndDate ?? row.eventEndDate;
      const datesChanged =
        parsed.data.eventStartDate !== undefined || parsed.data.eventEndDate !== undefined;

      if (datesChanged) {
        if (row.status !== 'DRAFT' && row.status !== 'CHANGES_REQUESTED_PRE') {
          res.status(409).json({
            error: 'Event dates can only be edited while batch is in DRAFT or CHANGES_REQUESTED_PRE.',
          });
          return;
        }
        if (nextEnd < nextStart) {
          res.status(400).json({
            error: 'End date must be on or after the start date.',
            code: 'VALIDATION_ERROR',
          });
          return;
        }
      }

      const currentSheets = await db
        .select()
        .from(batchDaySheets)
        .where(eq(batchDaySheets.batchId, row.id))
        .orderBy(asc(batchDaySheets.claimDate));

      if (datesChanged || parsed.data.daySheets) {
        const expectedDates = enumerateDates(nextStart, nextEnd);
        const expectedSet = new Set(expectedDates);
        const entryDateRows = await db
          .select({ claimDate: claimEntries.claimDate })
          .from(claimEntries)
          .where(eq(claimEntries.batchId, row.id));
        const datesWithEntries = new Set(entryDateRows.map((e) => e.claimDate));

        const droppedWithEntries = Array.from(datesWithEntries).filter((d) => !expectedSet.has(d));
        if (droppedWithEntries.length > 0) {
          res.status(409).json({
            error: `Cannot remove event date(s) that already contain roster entries: ${droppedWithEntries.map(formatDateDDMMYYYY).join(', ')}.`,
            code: 'SHEET_HAS_ENTRIES',
          });
          return;
        }

        const existingByDate = new Map(currentSheets.map((s) => [s.claimDate, s]));
        const providedByDate = new Map(
          (parsed.data.daySheets ?? []).map((ds) => [ds.claimDate, ds.ipmApplicationNo])
        );

        const missingIpms: string[] = [];
        const targetIpms: { claimDate: string; ipmApplicationNo: string }[] = [];
        const seenPayloadIpms = new Set<string>();
        for (const d of expectedDates) {
          const val = providedByDate.get(d) ?? existingByDate.get(d)?.ipmApplicationNo ?? null;
          if (!val) {
            missingIpms.push(formatDateDDMMYYYY(d));
          } else {
            if (seenPayloadIpms.has(val)) {
              res.status(400).json({
                error: `Duplicate Yellow Form Application No. ${val} across multiple event dates.`,
                code: 'VALIDATION_ERROR',
              });
              return;
            }
            seenPayloadIpms.add(val);
            targetIpms.push({ claimDate: d, ipmApplicationNo: val });
          }
        }

        if (missingIpms.length > 0) {
          res.status(400).json({
            error: `Provide a 7-digit Yellow Form Application No. for date(s): ${missingIpms.join(', ')}.`,
            code: 'DAY_SHEET_IPM_REQUIRED',
          });
          return;
        }

        const ipmList = targetIpms.map((t) => t.ipmApplicationNo);
        const dupOtherSheets = await db
          .select({ ipmApplicationNo: batchDaySheets.ipmApplicationNo, sheetCode: batchDaySheets.sheetCode })
          .from(batchDaySheets)
          .where(
            and(ne(batchDaySheets.batchId, row.id), inArray(batchDaySheets.ipmApplicationNo, ipmList))
          );
        if (dupOtherSheets.length > 0) {
          res.status(409).json({
            error: `Yellow Form Application No. ${dupOtherSheets[0].ipmApplicationNo} is already assigned to ${dupOtherSheets[0].sheetCode}.`,
            code: 'DUPLICATE_IPM_APPLICATION_NO',
          });
          return;
        }

        const dupOtherBatches = await db
          .select({ ipmApplicationNo: claimBatches.ipmApplicationNo, batchCode: claimBatches.batchCode })
          .from(claimBatches)
          .where(
            and(ne(claimBatches.id, row.id), inArray(claimBatches.ipmApplicationNo, ipmList))
          );
        if (dupOtherBatches.length > 0) {
          res.status(409).json({
            error: `Yellow Form Application No. ${dupOtherBatches[0].ipmApplicationNo} is already assigned to batch ${dupOtherBatches[0].batchCode}.`,
            code: 'DUPLICATE_IPM_APPLICATION_NO',
          });
          return;
        }

        await db.transaction(async (tx) => {
          // Delete sheets removed from the range (already verified to have zero claim_entries)
          for (const s of currentSheets) {
            if (!expectedSet.has(s.claimDate)) {
              await tx.delete(batchDaySheets).where(eq(batchDaySheets.id, s.id));
            }
          }
          const usedCodes = new Set(
            currentSheets.filter((s) => expectedSet.has(s.claimDate)).map((s) => s.sheetCode)
          );
          let seq = 1;
          for (const t of targetIpms) {
            const existing = existingByDate.get(t.claimDate);
            if (existing) {
              if (existing.ipmApplicationNo !== t.ipmApplicationNo) {
                await tx
                  .update(batchDaySheets)
                  .set({ ipmApplicationNo: t.ipmApplicationNo, updatedAt: new Date() })
                  .where(eq(batchDaySheets.id, existing.id));
              }
            } else {
              let code = `${row.batchCode}-D${seq}`;
              while (usedCodes.has(code)) {
                seq += 1;
                code = `${row.batchCode}-D${seq}`;
              }
              await tx.insert(batchDaySheets).values({
                batchId: row.id,
                claimDate: t.claimDate,
                sheetCode: code,
                ipmApplicationNo: t.ipmApplicationNo,
              });
              usedCodes.add(code);
              seq += 1;
            }
          }
        });
      }

      const updates: Partial<typeof claimBatches.$inferInsert> = { updatedAt: new Date() };
      if (datesChanged) {
        updates.eventStartDate = nextStart;
        updates.eventEndDate = nextEnd;
        updates.postDeadlineAt = new Date(computePostDeadlineIso(nextEnd));
      }
      if (parsed.data.inviteOpen === true) {
        const refreshedSheets = await db
          .select()
          .from(batchDaySheets)
          .where(eq(batchDaySheets.batchId, row.id))
          .orderBy(asc(batchDaySheets.claimDate));
        const expectedDates = enumerateDates(nextStart, nextEnd);
        const byDate = new Map(refreshedSheets.map((s) => [s.claimDate, s]));
        const missingForInvite = expectedDates
          .filter((d) => !byDate.get(d)?.ipmApplicationNo)
          .map(formatDateDDMMYYYY);
        if (missingForInvite.length > 0) {
          res.status(400).json({
            error: `Cannot open invite link until every event date has a 7-digit Yellow Form Application No. Missing: ${missingForInvite.join(', ')}.`,
            code: 'DAY_SHEET_IPM_REQUIRED',
          });
          return;
        }
        updates.inviteOpen = true;
      } else if (parsed.data.inviteOpen === false) {
        updates.inviteOpen = false;
      }

      if (parsed.data.purpose !== undefined) updates.purpose = parsed.data.purpose;
      if (parsed.data.additionalDetails !== undefined) {
        updates.additionalDetails = parsed.data.additionalDetails;
      }

      if (parsed.data.ipmApplicationNo !== undefined && parsed.data.ipmApplicationNo !== null) {
        const cleaned = parsed.data.ipmApplicationNo.trim();
        if (cleaned === '') {
          updates.ipmApplicationNo = null;
        } else {
          const check = ipmApplicationNoSchema.safeParse(cleaned);
          if (!check.success) {
            res.status(400).json({ error: check.error.issues[0].message });
            return;
          }
          const [dup] = await db
            .select({ batchCode: claimBatches.batchCode, eventName: claimBatches.eventName })
            .from(claimBatches)
            .where(
              and(ne(claimBatches.id, row.id), eq(claimBatches.ipmApplicationNo, check.data))
            )
            .limit(1);
          if (dup) {
            res.status(409).json({
              error: `IPM Application No. ${check.data} is already linked to batch ${dup.batchCode} (${dup.eventName}).`,
              code: 'DUPLICATE_IPM_APPLICATION_NO',
            });
            return;
          }
          updates.ipmApplicationNo = check.data;
          await appendAuditLog({
            batchId: row.id,
            actorEmail: user.email,
            actorRole: user.role,
            action: 'LINK_IPM_NO',
            fromStatus: row.status,
            toStatus: row.status,
            comment: `Linked physical Yellow Form IPM Application No. ${check.data}.`,
          });
        }
      } else if (datesChanged || parsed.data.daySheets) {
        const latestSheets = await db
          .select()
          .from(batchDaySheets)
          .where(eq(batchDaySheets.batchId, row.id))
          .orderBy(asc(batchDaySheets.claimDate));
        if (latestSheets.length === 1) {
          updates.ipmApplicationNo = latestSheets[0].ipmApplicationNo;
        }
      }

      await db.update(claimBatches).set(updates).where(eq(claimBatches.id, row.id));
      res.json({ batch: await enrichBatchById(row.id, true) });
    } catch (error) {
      if (extractPgCode(error) === '23505') {
        res.status(409).json({
          error: 'One or more Yellow Form Application Nos. are already assigned to another claim sheet.',
          code: 'DUPLICATE_IPM_APPLICATION_NO',
        });
        return;
      }
      handleRouteError(res, error, 'Failed to update batch');
    }
  });

  // --- ENTRIES ---
  app.post('/api/batches/:id/entries', requireAuth, async (req, res) => {
    try {
      const user = req.user!;
      const batch = await findBatchByIdOrCode(req.params.id);
      if (!batch) {
        res.status(404).json({ error: 'Batch not found.' });
        return;
      }
      const allowed =
        (user.role === 'CLUB_LEAD' && user.clubId === batch.clubId) ||
        user.role === 'ASSOCIATE_HOD' ||
        user.role === 'DOC_OFFICE_ADMIN';
      if (!allowed) {
        res.status(403).json({ error: 'Only the Club Lead can add roster rows.' });
        return;
      }
      if (!['DRAFT', 'CHANGES_REQUESTED_PRE', 'PRE_APPROVED', 'CHANGES_REQUESTED_POST'].includes(batch.status)) {
        res.status(409).json({ error: `Cannot add rows while batch is ${batch.status}.` });
        return;
      }

      const parsed = entryInputSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid entry row.' });
        return;
      }
      if (parsed.data.claimDate < batch.eventStartDate || parsed.data.claimDate > batch.eventEndDate) {
        res.status(400).json({
          error: `Date ${parsed.data.claimDate} must fall within ${batch.eventStartDate} to ${batch.eventEndDate}.`,
        });
        return;
      }

      const [dup] = await db
        .select({ id: claimEntries.id })
        .from(claimEntries)
        .where(
          and(
            eq(claimEntries.batchId, batch.id),
            eq(claimEntries.regNo, parsed.data.regNo),
            eq(claimEntries.claimDate, parsed.data.claimDate)
          )
        )
        .limit(1);
      if (dup) {
        res.status(409).json({
          error: `Student ${parsed.data.regNo} already has an entry on ${parsed.data.claimDate} in this batch.`,
        });
        return;
      }

      const isPostStage = batch.status === 'PRE_APPROVED' || batch.status === 'CHANGES_REQUESTED_POST';
      const [created] = await db
        .insert(claimEntries)
        .values({
          batchId: batch.id,
          regNo: parsed.data.regNo,
          studentName: toTitleCase(parsed.data.studentName),
          studentEmail: parsed.data.studentEmail ? parsed.data.studentEmail.toLowerCase() : null,
          className: normalizeClassCode(parsed.data.className),
          roleInEvent: parsed.data.roleInEvent,
          claimDate: parsed.data.claimDate,
          periods: parsed.data.periods,
          attendanceWithoutClaims: parsed.data.attendanceWithoutClaims.toFixed(2),
          attendanceWithClaims: parsed.data.attendanceWithClaims.toFixed(2),
          isBelow75Flag: parsed.data.attendanceWithoutClaims < 75,
          entryStatus: isPostStage ? 'ADDED_POST_EVENT' : 'PRE_SUBMITTED',
        })
        .returning();

      await db.update(claimBatches).set({ updatedAt: new Date() }).where(eq(claimBatches.id, batch.id));
      await syncBatchDaySheets(batch.id);
      res.status(201).json({ entry: mapEntryRow(created), batch: await enrichBatchById(batch.id, true) });
    } catch (error) {
      handleRouteError(res, error, 'Failed to add roster entry');
    }
  });

  app.patch('/api/batches/:id/entries/:entryId', requireAuth, async (req, res) => {
    try {
      const user = req.user!;
      const batch = await findBatchByIdOrCode(req.params.id);
      if (!batch) {
        res.status(404).json({ error: 'Batch not found.' });
        return;
      }
      const [entry] = await db
        .select()
        .from(claimEntries)
        .where(and(eq(claimEntries.id, req.params.entryId), eq(claimEntries.batchId, batch.id)))
        .limit(1);
      if (!entry) {
        res.status(404).json({ error: 'Roster entry not found.' });
        return;
      }

      const isLead = user.role === 'CLUB_LEAD' && user.clubId === batch.clubId;
      const isApprover =
        user.role === 'ASSOCIATE_HOD' ||
        (user.role === 'FACULTY_COORDINATOR' && user.assignedClubIds.includes(batch.clubId));

      if (!isLead && !isApprover && user.role !== 'DOC_OFFICE_ADMIN') {
        res.status(403).json({ error: 'Not authorized to modify this row.' });
        return;
      }

      const parsed = z
        .object({
          action: z.enum(['TOGGLE_ATTENDANCE', 'EXCLUDE_BY_APPROVER', 'RESTORE', 'UPDATE_PERIODS']),
          reason: z.string().trim().max(300).optional(),
          periods: z.array(z.enum(ALL_PERIODS)).min(1).max(6).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid entry update.' });
        return;
      }

      const updates: Partial<typeof claimEntries.$inferInsert> = { updatedAt: new Date() };

      if (parsed.data.action === 'EXCLUDE_BY_APPROVER') {
        if (!isApprover) {
          res.status(403).json({ error: 'Only faculty or Associate HoD can exclude rows during review.' });
          return;
        }
        updates.entryStatus = 'REMOVED_BY_APPROVER';
        updates.exclusionReason = parsed.data.reason || 'Excluded during approval review';
        await appendAuditLog({
          batchId: batch.id,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'EXCLUDE_ENTRY',
          fromStatus: batch.status,
          toStatus: batch.status,
          comment: `Excluded ${entry.regNo} (${entry.claimDate}): ${updates.exclusionReason}`,
        });
      } else if (parsed.data.action === 'TOGGLE_ATTENDANCE') {
        if (!isLead && user.role !== 'ASSOCIATE_HOD') {
          res.status(403).json({ error: 'Only the Club Lead can mark daily attendance.' });
          return;
        }
        if (entry.entryStatus === 'REMOVED_POST_EVENT') {
          updates.entryStatus = entry.inPreApprovalSnapshot ? 'PRE_APPROVED' : 'ADDED_POST_EVENT';
          updates.exclusionReason = null;
        } else {
          updates.entryStatus = 'REMOVED_POST_EVENT';
          updates.exclusionReason = parsed.data.reason || 'Marked No-Show post-event';
        }
      } else if (parsed.data.action === 'RESTORE') {
        updates.entryStatus = entry.inPreApprovalSnapshot
          ? 'PRE_APPROVED'
          : batch.status === 'DRAFT' || batch.status === 'CHANGES_REQUESTED_PRE'
          ? 'PRE_SUBMITTED'
          : 'ADDED_POST_EVENT';
        updates.exclusionReason = null;
      } else if (parsed.data.action === 'UPDATE_PERIODS' && parsed.data.periods) {
        updates.periods = parsed.data.periods;
        if (entry.inPreApprovalSnapshot && entry.preApprovedPeriods) {
          const addedExtra = parsed.data.periods.some((p) => !entry.preApprovedPeriods!.includes(p));
          updates.entryStatus = addedExtra ? 'ADDED_POST_EVENT' : 'PRE_APPROVED';
        }
      }

      const [updated] = await db
        .update(claimEntries)
        .set(updates)
        .where(eq(claimEntries.id, entry.id))
        .returning();
      await db.update(claimBatches).set({ updatedAt: new Date() }).where(eq(claimBatches.id, batch.id));

      res.json({ entry: mapEntryRow(updated), batch: await enrichBatchById(batch.id, true) });
    } catch (error) {
      handleRouteError(res, error, 'Failed to update roster entry');
    }
  });

  app.delete('/api/batches/:id/entries/:entryId', requireAuth, async (req, res) => {
    try {
      const user = req.user!;
      const batch = await findBatchByIdOrCode(req.params.id);
      if (!batch) {
        res.status(404).json({ error: 'Batch not found.' });
        return;
      }
      const allowed =
        (user.role === 'CLUB_LEAD' && user.clubId === batch.clubId) ||
        user.role === 'ASSOCIATE_HOD' ||
        user.role === 'DOC_OFFICE_ADMIN';
      if (!allowed) {
        res.status(403).json({ error: 'Not authorized to remove rows.' });
        return;
      }
      if (batch.status !== 'DRAFT' && batch.status !== 'CHANGES_REQUESTED_PRE') {
        res.status(409).json({
          error: 'After pre-approval, use No-Show toggle instead of deleting rows to preserve the audit trail.',
        });
        return;
      }
      await db
        .delete(claimEntries)
        .where(and(eq(claimEntries.id, req.params.entryId), eq(claimEntries.batchId, batch.id)));
      await db.update(claimBatches).set({ updatedAt: new Date() }).where(eq(claimBatches.id, batch.id));
      res.json({ batch: await enrichBatchById(batch.id, true) });
    } catch (error) {
      handleRouteError(res, error, 'Failed to delete roster entry');
    }
  });

  // --- BULK CSV / XLSX IMPORT ---
  app.post('/api/batches/:id/import', requireAuth, upload.single('file'), async (req, res) => {
    try {
      const user = req.user!;
      const batch = await findBatchByIdOrCode(req.params.id);
      if (!batch) {
        res.status(404).json({ error: 'Batch not found.' });
        return;
      }
      if (
        !(user.role === 'CLUB_LEAD' && user.clubId === batch.clubId) &&
        user.role !== 'ASSOCIATE_HOD' &&
        user.role !== 'DOC_OFFICE_ADMIN'
      ) {
        res.status(403).json({ error: 'Only the Club Lead can import rosters.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Upload a .csv or .xlsx file.' });
        return;
      }

      const dryRun = req.query.commit !== 'true';
      const rawRows: Record<string, string>[] = [];
      const ext = path.extname(req.file.originalname || '').toLowerCase();

      if (ext === '.xlsx') {
        const wb = new ExcelJS.Workbook();
        const buf = Buffer.from(req.file.buffer);
        await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
        const ws = wb.worksheets[0];
        if (!ws) throw new Error('Worksheet is empty.');
        const headers: string[] = [];
        ws.getRow(1).eachCell((cell, colNumber) => {
          headers[colNumber] = String(cell.value ?? '').trim();
        });
        ws.eachRow((row, rowNumber) => {
          if (rowNumber === 1) return;
          const obj: Record<string, string> = {};
          let nonEmpty = false;
          headers.forEach((h, colIdx) => {
            if (!h) return;
            const val = row.getCell(colIdx).text?.trim() ?? '';
            if (val) nonEmpty = true;
            obj[h] = val;
          });
          if (nonEmpty) rawRows.push(obj);
        });
      } else {
        const csvText = req.file.buffer.toString('utf8');
        const parsed = Papa.parse<Record<string, string>>(csvText, {
          header: true,
          skipEmptyLines: true,
        });
        for (const r of parsed.data) rawRows.push(r);
      }

      const pick = (row: Record<string, string>, keys: string[]): string => {
        for (const k of Object.keys(row)) {
          const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (keys.includes(norm)) return String(row[k] ?? '').trim();
        }
        return '';
      };

      const validRows: (typeof claimEntries.$inferInsert)[] = [];
      const errors: { rowNumber: number; regNo: string; message: string }[] = [];
      const isPostStage = batch.status === 'PRE_APPROVED' || batch.status === 'CHANGES_REQUESTED_POST';

      rawRows.forEach((r, idx) => {
        const rowNumber = idx + 2;
        const regNo = pick(r, ['regno', 'registerno', 'registernumber', 'reg']);
        const studentName = pick(r, ['studentname', 'name']);
        const studentEmail = pick(r, ['studentemail', 'email']);
        const className = normalizeClassCode(pick(r, ['classname', 'class']));
        const roleInEvent = pick(r, ['roleinevent', 'role']) || 'Volunteer';
        const rawDate = pick(r, ['date', 'claimdate']);
        const claimDate = parseDateFlexible(rawDate);
        const periods = pick(r, ['periods', 'absenthours', 'hours'])
          .split(/[|,;\s]+/)
          .map((p) => p.trim())
          .filter(Boolean);
        const withoutPct = Number(
          pick(r, ['currentpercentagewithoutclaims', 'attendancewithoutclaims', 'withoutclaims', 'attendancewithout'])
        );
        const withPct = Number(
          pick(r, ['attendancewithclaims', 'withclaims', 'attendancewith'])
        );

        if (!claimDate) {
          errors.push({ rowNumber, regNo, message: `Invalid date "${rawDate}". Use DD.MM.YYYY or YYYY-MM-DD.` });
          return;
        }
        if (claimDate < batch.eventStartDate || claimDate > batch.eventEndDate) {
          errors.push({
            rowNumber,
            regNo,
            message: `Date ${claimDate} is outside event range (${batch.eventStartDate} to ${batch.eventEndDate}).`,
          });
          return;
        }

        const validated = entryInputSchema.safeParse({
          regNo,
          studentName,
          studentEmail: studentEmail || null,
          className,
          roleInEvent,
          claimDate,
          periods,
          attendanceWithoutClaims: withoutPct,
          attendanceWithClaims: withPct,
        });
        if (!validated.success) {
          errors.push({
            rowNumber,
            regNo,
            message: validated.error.issues.map((i) => i.message).join('; '),
          });
          return;
        }

        validRows.push({
          batchId: batch.id,
          regNo: validated.data.regNo,
          studentName: toTitleCase(validated.data.studentName),
          studentEmail: validated.data.studentEmail || null,
          className: normalizeClassCode(validated.data.className),
          roleInEvent: validated.data.roleInEvent,
          claimDate: validated.data.claimDate,
          periods: validated.data.periods,
          attendanceWithoutClaims: validated.data.attendanceWithoutClaims.toFixed(2),
          attendanceWithClaims: validated.data.attendanceWithClaims.toFixed(2),
          isBelow75Flag: validated.data.attendanceWithoutClaims < 75,
          entryStatus: isPostStage ? 'ADDED_POST_EVENT' : 'PRE_SUBMITTED',
        });
      });

      if (!dryRun && validRows.length > 0 && errors.length === 0) {
        let inserted = 0;
        for (const vr of validRows) {
          const rows = await db
            .insert(claimEntries)
            .values(vr)
            .onConflictDoNothing()
            .returning({ id: claimEntries.id });
          if (rows.length > 0) inserted += 1;
        }
        await db.update(claimBatches).set({ updatedAt: new Date() }).where(eq(claimBatches.id, batch.id));
        await syncBatchDaySheets(batch.id);
        res.json({
          committed: true,
          inserted,
          skippedDuplicates: validRows.length - inserted,
          errors,
          batch: await enrichBatchById(batch.id, true),
        });
        return;
      }

      res.json({
        committed: false,
        totalRows: rawRows.length,
        validCount: validRows.length,
        flaggedBelow75: validRows.filter((v) => v.isBelow75Flag).length,
        errors,
      });
    } catch (error) {
      handleRouteError(res, error, 'Roster import failed');
    }
  });

  // --- ATOMIC STATE MACHINE TRANSITIONS ---
  app.post('/api/batches/:id/transition', requireAuth, async (req, res) => {
    try {
      const user = req.user!;
      const batchRow = await findBatchByIdOrCode(req.params.id);
      if (!batchRow) {
        res.status(404).json({ error: 'Batch not found.' });
        return;
      }

      const parsed = z
        .object({
          action: z.enum([
            'SUBMIT_PRE',
            'L1_PRE_APPROVE',
            'L2_PRE_APPROVE',
            'REQUEST_CHANGES_PRE',
            'REJECT',
            'SUBMIT_POST',
            'L1_POST_VERIFY',
            'L2_DELTA_APPROVE',
            'REQUEST_CHANGES_POST',
            'REQUEST_LATE_OVERRIDE',
            'LATE_OVERRIDE',
            'MARK_KP_ENTERED',
          ]),
          comment: z.string().trim().max(500).optional(),
          ipmApplicationNo: z.string().trim().optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid transition request.' });
        return;
      }

      const { action, comment } = parsed.data;
      const fromStatus = batchRow.status;
      const now = new Date();
      const [club] = await db.select().from(clubs).where(eq(clubs.id, batchRow.clubId)).limit(1);
      const entryRows = await db
        .select()
        .from(claimEntries)
        .where(eq(claimEntries.batchId, batchRow.id));
      const mappedFaculty = (
        await db
          .select({ email: clubFacultyMap.facultyEmail })
          .from(clubFacultyMap)
          .where(and(eq(clubFacultyMap.clubId, batchRow.clubId), eq(clubFacultyMap.isActive, true)))
      ).map((m) => m.email);
      const isMappedFaculty =
        user.role === 'FACULTY_COORDINATOR' && user.assignedClubIds.includes(batchRow.clubId);
      const isClubLead = user.role === 'CLUB_LEAD' && user.clubId === batchRow.clubId;
      const baseUrl = getBaseUrl(req);

      if (action === 'SUBMIT_PRE') {
        if (!isClubLead && user.role !== 'ASSOCIATE_HOD' && user.role !== 'DOC_OFFICE_ADMIN') {
          res.status(403).json({ error: 'Only the Club Lead can submit for Pre-Approval.' });
          return;
        }
        if (batchRow.status !== 'DRAFT' && batchRow.status !== 'CHANGES_REQUESTED_PRE') {
          res.status(409).json({ error: `Cannot submit from status ${batchRow.status}.` });
          return;
        }
        const activeCount = entryRows.filter(
          (e) => e.entryStatus !== 'REMOVED_BY_APPROVER' && e.entryStatus !== 'REMOVED_POST_EVENT'
        ).length;
        if (activeCount === 0) {
          res.status(400).json({ error: 'Add at least one student-day row before submitting.' });
          return;
        }
        const preSheets = await syncBatchDaySheets(batchRow.id);
        const expectedPreDates = enumerateDates(batchRow.eventStartDate, batchRow.eventEndDate);
        const preByDate = new Map(preSheets.map((s) => [s.claimDate, s]));
        const missingPreDates = Array.from(
          new Set([
            ...expectedPreDates.filter((d) => !preByDate.get(d)?.ipmApplicationNo),
            ...preSheets.filter((s) => !s.ipmApplicationNo).map((s) => s.claimDate),
          ])
        ).sort();
        if (missingPreDates.length > 0) {
          res.status(400).json({
            error: `Assign a 7-digit Yellow Form Application No. to every daily claim sheet before submitting for L1 Pre-Approval. Missing: ${missingPreDates.map(formatDateDDMMYYYY).join(', ')}.`,
            code: 'DAY_SHEET_IPM_REQUIRED',
          });
          return;
        }
        await db
          .update(claimBatches)
          .set({ status: 'PENDING_L1_PRE', inviteOpen: false, lastComment: comment || null, updatedAt: now })
          .where(eq(claimBatches.id, batchRow.id));
        await appendAuditLog({
          batchId: batchRow.id,
          actorEmail: user.email,
          actorRole: user.role,
          action,
          fromStatus,
          toStatus: 'PENDING_L1_PRE',
          comment,
        });
        await sendPortalEmail({
          batchId: batchRow.id,
          to: mappedFaculty,
          subject: `[L1 Pre-Approval] ${batchRow.eventName} (${batchRow.batchCode})`,
          bodyPreview: `${club?.name ?? 'DoC Club'} submitted ${activeCount} student-day rows for L1 approval.`,
        });
      } else if (action === 'L1_PRE_APPROVE') {
        if (!isMappedFaculty) {
          res.status(403).json({ error: 'Only a mapped Faculty Coordinator for this club can grant L1 approval.' });
          return;
        }
        // Atomic first-to-approve conditional UPDATE
        const updated = await db
          .update(claimBatches)
          .set({
            status: 'PENDING_L2_PRE',
            l1PreApprovedBy: user.email,
            l1PreApprovedAt: now,
            lastComment: comment || 'L1 Faculty pre-approval granted.',
            updatedAt: now,
          })
          .where(and(eq(claimBatches.id, batchRow.id), eq(claimBatches.status, 'PENDING_L1_PRE')))
          .returning({ id: claimBatches.id });
        if (updated.length === 0) {
          res.status(409).json({
            error: `Already approved by ${batchRow.l1PreApprovedBy || 'another coordinator'}.`,
          });
          return;
        }
        await appendAuditLog({
          batchId: batchRow.id,
          actorEmail: user.email,
          actorRole: user.role,
          action,
          fromStatus,
          toStatus: 'PENDING_L2_PRE',
          comment,
        });
        const hodEmails = (
          await db
            .select({ email: usersRoles.email })
            .from(usersRoles)
            .where(and(eq(usersRoles.isActive, true), eq(usersRoles.role, 'ASSOCIATE_HOD')))
        ).map((u) => u.email);
        await sendPortalEmail({
          batchId: batchRow.id,
          to: hodEmails,
          subject: `[L2 HoD Approval] ${batchRow.eventName} (${batchRow.batchCode})`,
          bodyPreview: `L1 cleared by ${user.fullName}. Review and seal pre-approval snapshot.`,
        });
      } else if (action === 'L2_PRE_APPROVE') {
        if (user.role !== 'ASSOCIATE_HOD') {
          res.status(403).json({ error: 'Only the Associate HoD can grant L2 Pre-Approval.' });
          return;
        }
        if (batchRow.status !== 'PENDING_L2_PRE') {
          res.status(409).json({ error: `Batch is currently ${batchRow.status}, not awaiting L2.` });
          return;
        }
        for (const e of entryRows) {
          if (e.entryStatus !== 'REMOVED_BY_APPROVER') {
            await db
              .update(claimEntries)
              .set({
                entryStatus: 'PRE_APPROVED',
                inPreApprovalSnapshot: true,
                preApprovedPeriods: e.periods,
                updatedAt: now,
              })
              .where(eq(claimEntries.id, e.id));
          }
        }
        const refreshedEntries = (
          await db.select().from(claimEntries).where(eq(claimEntries.batchId, batchRow.id))
        ).map(mapEntryRow);
        const hash = computeCanonicalRosterHash(refreshedEntries, 'PRE');

        await db
          .update(claimBatches)
          .set({
            status: 'PRE_APPROVED',
            l2PreApprovedBy: user.email,
            l2PreApprovedAt: now,
            preApprovalHash: hash,
            lastComment: comment || 'Pre-approval sealed with SHA-256 snapshot.',
            updatedAt: now,
          })
          .where(eq(claimBatches.id, batchRow.id));

        await appendAuditLog({
          batchId: batchRow.id,
          actorEmail: user.email,
          actorRole: user.role,
          action,
          fromStatus,
          toStatus: 'PRE_APPROVED',
          comment,
          rosterHash: hash,
        });
        await sendPortalEmail({
          batchId: batchRow.id,
          to: [batchRow.submittedByEmail],
          subject: `[Gate Pass Live] ${batchRow.eventName} Pre-Approved (${batchRow.batchCode})`,
          bodyPreview: `Pre-approval sealed (SHA-256: ${hash.slice(0, 12)}...). Verify: ${baseUrl}/verify/${batchRow.batchCode}`,
        });
      } else if (action === 'REQUEST_CHANGES_PRE' || action === 'REQUEST_CHANGES_POST') {
        if (!isMappedFaculty && user.role !== 'ASSOCIATE_HOD') {
          res.status(403).json({ error: 'Only Faculty Coordinator or Associate HoD can request edits.' });
          return;
        }
        if (!comment || comment.length < 3) {
          res.status(400).json({ error: 'Include a brief note explaining what needs editing.' });
          return;
        }
        const toStatus =
          action === 'REQUEST_CHANGES_PRE' ? 'CHANGES_REQUESTED_PRE' : 'CHANGES_REQUESTED_POST';
        await db
          .update(claimBatches)
          .set({ status: toStatus, lastComment: comment, updatedAt: now })
          .where(eq(claimBatches.id, batchRow.id));
        await appendAuditLog({
          batchId: batchRow.id,
          actorEmail: user.email,
          actorRole: user.role,
          action,
          fromStatus,
          toStatus,
          comment,
        });
      } else if (action === 'REJECT') {
        if (!isMappedFaculty && user.role !== 'ASSOCIATE_HOD') {
          res.status(403).json({ error: 'Only Faculty Coordinator or Associate HoD can reject batches.' });
          return;
        }
        if (!comment || comment.length < 3) {
          res.status(400).json({ error: 'Include a rejection reason.' });
          return;
        }
        await db
          .update(claimBatches)
          .set({ status: 'REJECTED', lastComment: comment, updatedAt: now })
          .where(eq(claimBatches.id, batchRow.id));
        await appendAuditLog({
          batchId: batchRow.id,
          actorEmail: user.email,
          actorRole: user.role,
          action,
          fromStatus,
          toStatus: 'REJECTED',
          comment,
        });
      } else if (action === 'SUBMIT_POST') {
        if (!isClubLead && user.role !== 'ASSOCIATE_HOD' && user.role !== 'DOC_OFFICE_ADMIN') {
          res.status(403).json({ error: 'Only the Club Lead can submit post-event verification.' });
          return;
        }
        if (batchRow.status !== 'PRE_APPROVED' && batchRow.status !== 'CHANGES_REQUESTED_POST') {
          res.status(409).json({
            error:
              batchRow.status === 'EXPIRED_LOCKED'
                ? 'Submission deadline expired. Request a Late Override from the Associate HoD.'
                : `Cannot submit post-event verification from ${batchRow.status}.`,
          });
          return;
        }
        const syncedSheets = await syncBatchDaySheets(batchRow.id);
        const missingIpmDates = syncedSheets
          .filter((s) => !s.ipmApplicationNo)
          .map((s) => `${s.sheetCode} (${formatDateDDMMYYYY(s.claimDate)})`);
        if (missingIpmDates.length > 0) {
          res.status(400).json({
            error: `Legacy daily sheet(s) are missing a 7-digit Yellow Form Application No. Assign them in the Daily Claim Sheet tab first: ${missingIpmDates.join(', ')}.`,
            code: 'DAY_SHEET_IPM_REQUIRED',
          });
          return;
        }
        const summaryIpmList = syncedSheets
          .map((s) => `${s.sheetCode}:${s.ipmApplicationNo}`)
          .join(', ');
        const note =
          comment ||
          `Post-event verification submitted for ${syncedSheets.length} daily claim sheet(s) [${summaryIpmList}].`;
        await db
          .update(claimBatches)
          .set({
            status: 'PENDING_L1_POST',
            lastComment: note,
            updatedAt: now,
          })
          .where(eq(claimBatches.id, batchRow.id));
        await appendAuditLog({
          batchId: batchRow.id,
          actorEmail: user.email,
          actorRole: user.role,
          action,
          fromStatus,
          toStatus: 'PENDING_L1_POST',
          comment: note,
        });
        await sendPortalEmail({
          batchId: batchRow.id,
          to: mappedFaculty,
          subject: `[Post-Event Verify] ${batchRow.eventName} (${syncedSheets.length} Daily Sheet${syncedSheets.length === 1 ? '' : 's'})`,
          bodyPreview: `${club?.name ?? 'DoC Club'} submitted actual attendance across ${syncedSheets.length} daily sheet(s) [${summaryIpmList}].`,
        });
      } else if (action === 'L1_POST_VERIFY') {
        if (!isMappedFaculty) {
          res.status(403).json({ error: 'Only a mapped Faculty Coordinator can verify post-event attendance.' });
          return;
        }
        if (batchRow.status !== 'PENDING_L1_POST') {
          res.status(409).json({ error: `Batch is not awaiting post-event verification (${batchRow.status}).` });
          return;
        }
        const hasAddedDelta = entryRows.some((e) => e.entryStatus === 'ADDED_POST_EVENT');
        if (hasAddedDelta) {
          const note = comment || 'Added rows/periods detected post-event; routed to Associate HoD for delta sign-off.';
          await db
            .update(claimBatches)
            .set({
              postVerifiedBy: user.email,
              postVerifiedAt: now,
              status: 'PENDING_L2_DELTA',
              lastComment: note,
              updatedAt: now,
            })
            .where(eq(claimBatches.id, batchRow.id));
          await appendAuditLog({
            batchId: batchRow.id,
            actorEmail: user.email,
            actorRole: user.role,
            action,
            fromStatus,
            toStatus: 'PENDING_L2_DELTA',
            comment: note,
          });
        } else {
          for (const e of entryRows) {
            if (e.entryStatus === 'PRE_APPROVED' || e.entryStatus === 'PRE_SUBMITTED') {
              await db
                .update(claimEntries)
                .set({ entryStatus: 'VERIFIED_FINAL', updatedAt: now })
                .where(eq(claimEntries.id, e.id));
            }
          }
          const refreshedEntries = (
            await db.select().from(claimEntries).where(eq(claimEntries.batchId, batchRow.id))
          ).map(mapEntryRow);
          const finalHash = computeCanonicalRosterHash(refreshedEntries, 'FINAL');
          const note = comment || 'Verified post-event with no unauthorized additions. Sent to DoC Office.';
          await db
            .update(claimBatches)
            .set({
              postVerifiedBy: user.email,
              postVerifiedAt: now,
              finalApprovalHash: finalHash,
              status: 'READY_FOR_OFFICE',
              lastComment: note,
              updatedAt: now,
            })
            .where(eq(claimBatches.id, batchRow.id));
          await appendAuditLog({
            batchId: batchRow.id,
            actorEmail: user.email,
            actorRole: user.role,
            action,
            fromStatus,
            toStatus: 'READY_FOR_OFFICE',
            comment: note,
            rosterHash: finalHash,
          });
        }
      } else if (action === 'L2_DELTA_APPROVE') {
        if (user.role !== 'ASSOCIATE_HOD') {
          res.status(403).json({ error: 'Only the Associate HoD can approve post-event additions.' });
          return;
        }
        if (batchRow.status !== 'PENDING_L2_DELTA') {
          res.status(409).json({ error: 'Batch is not awaiting delta approval.' });
          return;
        }
        for (const e of entryRows) {
          if (['ADDED_POST_EVENT', 'PRE_APPROVED', 'PRE_SUBMITTED'].includes(e.entryStatus)) {
            await db
              .update(claimEntries)
              .set({ entryStatus: 'VERIFIED_FINAL', updatedAt: now })
              .where(eq(claimEntries.id, e.id));
          }
        }
        const refreshedEntries = (
          await db.select().from(claimEntries).where(eq(claimEntries.batchId, batchRow.id))
        ).map(mapEntryRow);
        const finalHash = computeCanonicalRosterHash(refreshedEntries, 'FINAL');
        const note = comment || 'Delta additions approved by Associate HoD. Released to DoC Office.';
        await db
          .update(claimBatches)
          .set({
            finalApprovalHash: finalHash,
            status: 'READY_FOR_OFFICE',
            lastComment: note,
            updatedAt: now,
          })
          .where(eq(claimBatches.id, batchRow.id));
        await appendAuditLog({
          batchId: batchRow.id,
          actorEmail: user.email,
          actorRole: user.role,
          action,
          fromStatus,
          toStatus: 'READY_FOR_OFFICE',
          comment: note,
          rosterHash: finalHash,
        });
      } else if (action === 'REQUEST_LATE_OVERRIDE') {
        if (!isClubLead && user.role !== 'DOC_OFFICE_ADMIN') {
          res.status(403).json({ error: 'Only the Club Lead can request a late override.' });
          return;
        }
        if (!comment || comment.length < 5) {
          res.status(400).json({ error: 'Provide a clear reason for missing the 3-day deadline.' });
          return;
        }
        await db
          .update(claimBatches)
          .set({ lateOverrideRequestedReason: comment, updatedAt: now })
          .where(eq(claimBatches.id, batchRow.id));
        await appendAuditLog({
          batchId: batchRow.id,
          actorEmail: user.email,
          actorRole: user.role,
          action,
          fromStatus,
          toStatus: batchRow.status,
          comment,
        });
      } else if (action === 'LATE_OVERRIDE') {
        if (user.role !== 'ASSOCIATE_HOD') {
          res.status(403).json({ error: 'Only the Associate HoD can grant a late override.' });
          return;
        }
        const reason = comment || batchRow.lateOverrideRequestedReason || 'Approved late submission';
        await db
          .update(claimBatches)
          .set({
            lateOverrideGranted: true,
            lateOverrideBy: user.email,
            lateOverrideReason: reason,
            postDeadlineAt: new Date(Date.now() + 24 * 3600000),
            status: 'PRE_APPROVED',
            lastComment: `Late override granted for 24h: ${reason}`,
            updatedAt: now,
          })
          .where(eq(claimBatches.id, batchRow.id));
        await appendAuditLog({
          batchId: batchRow.id,
          actorEmail: user.email,
          actorRole: user.role,
          action,
          fromStatus,
          toStatus: 'PRE_APPROVED',
          comment: reason,
        });
      } else if (action === 'MARK_KP_ENTERED') {
        if (user.role !== 'DOC_OFFICE_ADMIN' && user.role !== 'ASSOCIATE_HOD') {
          res.status(403).json({ error: 'Only DoC Office Admin can mark a batch as Entered in KP.' });
          return;
        }
        if (batchRow.status !== 'READY_FOR_OFFICE') {
          res.status(409).json({ error: 'Only READY_FOR_OFFICE batches can be marked Entered in KP.' });
          return;
        }
        const note = comment || 'Entered into KnowledgePro attendance ERP.';
        await db
          .update(claimBatches)
          .set({
            status: 'ENTERED_IN_KP',
            kpEnteredBy: user.email,
            kpEnteredAt: now,
            lastComment: note,
            updatedAt: now,
          })
          .where(eq(claimBatches.id, batchRow.id));
        await appendAuditLog({
          batchId: batchRow.id,
          actorEmail: user.email,
          actorRole: user.role,
          action,
          fromStatus,
          toStatus: 'ENTERED_IN_KP',
          comment: note,
          rosterHash: batchRow.finalApprovalHash,
        });
        const activeRows = entryRows.filter(
          (e) =>
            e.entryStatus !== 'REMOVED_BY_APPROVER' &&
            e.entryStatus !== 'REMOVED_POST_EVENT'
        );
        const recipientSet = new Set<string>();
        for (const e of activeRows) {
          if (e.studentEmail && e.studentEmail.trim()) {
            recipientSet.add(e.studentEmail.trim().toLowerCase());
          }
          if (e.submittedByEmail && e.submittedByEmail.trim()) {
            recipientSet.add(e.submittedByEmail.trim().toLowerCase());
          }
        }
        await sendPortalEmail({
          batchId: batchRow.id,
          to: Array.from(recipientSet),
          subject: `[KP Entry Complete] ${batchRow.eventName} — Digital Student Copy Ready`,
          bodyPreview: `Your claim under IPM Application No. ${batchRow.ipmApplicationNo ?? batchRow.batchCode} has been entered in KnowledgePro. Contact your Club Lead or DoC Office for the signed Student Copy PDF.`,
        });
      }

      res.json({ batch: await enrichBatchById(batchRow.id, true) });
    } catch (error) {
      handleRouteError(res, error, 'Batch transition failed');
    }
  });

  // --- DAILY CLAIM SHEETS (1 DATE = 1 SHEET) ---
  app.patch('/api/batches/:id/day-sheets/:sheetId', requireAuth, async (req, res) => {
    try {
      const user = req.user!;
      const batchRow = await findBatchByIdOrCode(req.params.id);
      if (!batchRow) {
        res.status(404).json({ error: 'Batch not found.' });
        return;
      }
      const canEditMeta =
        user.role === 'ASSOCIATE_HOD' ||
        user.role === 'DOC_OFFICE_ADMIN' ||
        (user.role === 'CLUB_LEAD' && user.clubId === batchRow.clubId);
      if (!canEditMeta) {
        res.status(403).json({ error: 'Only the mapped Club Lead, Associate HoD, or DoC Office can update a daily sheet IPM Application No.' });
        return;
      }

      const [sheet] = await db
        .select()
        .from(batchDaySheets)
        .where(
          and(
            eq(batchDaySheets.id, req.params.sheetId),
            eq(batchDaySheets.batchId, batchRow.id)
          )
        )
        .limit(1);
      if (!sheet) {
        res.status(404).json({ error: 'Daily claim sheet not found for this batch.' });
        return;
      }

      const parsed = z
        .object({
          ipmApplicationNo: z.string().trim().nullable(),
          reason: z.string().trim().max(500).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide ipmApplicationNo (7 digits) and optional reason.' });
        return;
      }

      const isPreEditable =
        batchRow.status === 'DRAFT' || batchRow.status === 'CHANGES_REQUESTED_PRE';
      const isOverrideRole =
        user.role === 'ASSOCIATE_HOD' || user.role === 'DOC_OFFICE_ADMIN';
      const isLegacyBackfill = sheet.ipmApplicationNo === null;

      // Edit & lock rules:
      // - CLUB_LEAD may edit in DRAFT / CHANGES_REQUESTED_PRE (or backfill a legacy NULL sheet).
      // - After DRAFT / CHANGES_REQUESTED_PRE, assigned numbers are LOCKED from CLUB_LEAD.
      // - ASSOCIATE_HOD / DOC_OFFICE_ADMIN may replace an assigned number past DRAFT only with a mandatory reason.
      if (!isPreEditable && !isOverrideRole && !isLegacyBackfill) {
        res.status(403).json({
          error: `Yellow Form Application No. for ${sheet.sheetCode} (${formatDateDDMMYYYY(sheet.claimDate)}) is locked after submission. Contact Associate HoD or DoC Office to replace it.`,
          code: 'IPM_LOCKED',
        });
        return;
      }

      const cleaned = parsed.data.ipmApplicationNo?.trim() ?? '';
      if (cleaned === '' && !isPreEditable) {
        res.status(400).json({
          error: 'Clearing an assigned Yellow Form Application No. is not allowed after submission.',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      const overrideReason = parsed.data.reason?.trim() ?? '';
      if (!isPreEditable && !isLegacyBackfill && isOverrideRole && overrideReason.length < 3) {
        res.status(400).json({
          error: 'A replacement reason (at least 3 characters) is required to override a locked Yellow Form Application No.',
          code: 'REASON_REQUIRED',
        });
        return;
      }

      let nextIpm: string | null = null;
      if (cleaned !== '') {
        const ipmCheck = ipmApplicationNoSchema.safeParse(cleaned);
        if (!ipmCheck.success) {
          res.status(400).json({ error: ipmCheck.error.issues[0].message, code: 'VALIDATION_ERROR' });
          return;
        }
        nextIpm = ipmCheck.data;

        const [dupSheet] = await db
          .select({ sheetCode: batchDaySheets.sheetCode, claimDate: batchDaySheets.claimDate })
          .from(batchDaySheets)
          .where(and(ne(batchDaySheets.id, sheet.id), eq(batchDaySheets.ipmApplicationNo, nextIpm)))
          .limit(1);
        if (dupSheet) {
          res.status(409).json({
            error: `IPM Application No. ${nextIpm} is already linked to daily sheet ${dupSheet.sheetCode} (${dupSheet.claimDate}).`,
            code: 'DUPLICATE_IPM_APPLICATION_NO',
          });
          return;
        }

        const [dupBatch] = await db
          .select({ batchCode: claimBatches.batchCode, eventName: claimBatches.eventName })
          .from(claimBatches)
          .where(and(ne(claimBatches.id, batchRow.id), eq(claimBatches.ipmApplicationNo, nextIpm)))
          .limit(1);
        if (dupBatch) {
          res.status(409).json({
            error: `IPM Application No. ${nextIpm} is already linked to batch ${dupBatch.batchCode} (${dupBatch.eventName}).`,
            code: 'DUPLICATE_IPM_APPLICATION_NO',
          });
          return;
        }
      }

      const oldIpm = sheet.ipmApplicationNo;
      const now = new Date();
      await db
        .update(batchDaySheets)
        .set({ ipmApplicationNo: nextIpm, updatedAt: now })
        .where(eq(batchDaySheets.id, sheet.id));

      // Keep parent batch's legacy ipmApplicationNo in sync only for single-day batches
      const allSheets = await db
        .select({ id: batchDaySheets.id })
        .from(batchDaySheets)
        .where(eq(batchDaySheets.batchId, batchRow.id));
      if (allSheets.length === 1) {
        await db
          .update(claimBatches)
          .set({ ipmApplicationNo: nextIpm, updatedAt: now })
          .where(eq(claimBatches.id, batchRow.id));
      } else {
        await db
          .update(claimBatches)
          .set({ updatedAt: now })
          .where(eq(claimBatches.id, batchRow.id));
      }

      const auditComment = !isPreEditable && !isLegacyBackfill && isOverrideRole
        ? `Replaced Yellow Form App No. on ${sheet.sheetCode} (${formatDateDDMMYYYY(sheet.claimDate)}): ${oldIpm ?? 'NULL'} → ${nextIpm ?? 'NULL'}. Reason: ${overrideReason}`
        : isLegacyBackfill && nextIpm
        ? `Backfilled legacy Yellow Form App No. on ${sheet.sheetCode} (${formatDateDDMMYYYY(sheet.claimDate)}): NULL → ${nextIpm}${overrideReason ? `. Reason: ${overrideReason}` : ''}.`
        : nextIpm
        ? `Updated Yellow Form App No. on ${sheet.sheetCode} (${formatDateDDMMYYYY(sheet.claimDate)}): ${oldIpm ?? 'NULL'} → ${nextIpm}.`
        : `Cleared Yellow Form App No. on ${sheet.sheetCode} (${formatDateDDMMYYYY(sheet.claimDate)}) (was ${oldIpm ?? 'NULL'}).`;

      await appendAuditLog({
        batchId: batchRow.id,
        actorEmail: user.email,
        actorRole: user.role,
        action: !isPreEditable && !isLegacyBackfill ? 'OVERRIDE_IPM_NO' : 'LINK_IPM_NO',
        fromStatus: batchRow.status,
        toStatus: batchRow.status,
        comment: auditComment,
      });

      res.json({ batch: await enrichBatchById(batchRow.id, true) });
    } catch (error) {
      if (extractPgCode(error) === '23505') {
        res.status(409).json({
          error: 'That IPM Application No. is already assigned to another claim sheet.',
          code: 'DUPLICATE_IPM_APPLICATION_NO',
        });
        return;
      }
      handleRouteError(res, error, 'Failed to update daily claim sheet');
    }
  });

  app.post(
    '/api/batches/:id/day-sheets/:sheetId/mark-kp',
    requireAuth,
    requireRoles('DOC_OFFICE_ADMIN', 'ASSOCIATE_HOD'),
    async (req, res) => {
      try {
        const user = req.user!;
        const batchRow = await findBatchByIdOrCode(req.params.id);
        if (!batchRow) {
          res.status(404).json({ error: 'Batch not found.' });
          return;
        }
        if (batchRow.status !== 'READY_FOR_OFFICE') {
          res.status(409).json({
            error: 'Only READY_FOR_OFFICE batches can have daily sheets marked Entered in KP.',
          });
          return;
        }
        const [sheet] = await db
          .select()
          .from(batchDaySheets)
          .where(
            and(
              eq(batchDaySheets.id, req.params.sheetId),
              eq(batchDaySheets.batchId, batchRow.id)
            )
          )
          .limit(1);
        if (!sheet) {
          res.status(404).json({ error: 'Daily claim sheet not found for this batch.' });
          return;
        }

        const parsed = z
          .object({ comment: z.string().trim().max(500).optional() })
          .safeParse(req.body ?? {});
        const now = new Date();
        const note =
          (parsed.success && parsed.data.comment) ||
          `Daily sheet ${sheet.sheetCode} (${sheet.claimDate}) entered into KnowledgePro.`;

        await db
          .update(batchDaySheets)
          .set({ kpEnteredBy: user.email, kpEnteredAt: now, updatedAt: now })
          .where(eq(batchDaySheets.id, sheet.id));

        await appendAuditLog({
          batchId: batchRow.id,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'MARK_DAY_KP_ENTERED',
          fromStatus: batchRow.status,
          toStatus: batchRow.status,
          comment: note,
          rosterHash: batchRow.finalApprovalHash,
        });

        // Transition parent batch to ENTERED_IN_KP only once EVERY daily sheet has kpEnteredAt set
        const allSheets = await db
          .select()
          .from(batchDaySheets)
          .where(eq(batchDaySheets.batchId, batchRow.id));
        const allEntered = allSheets.length > 0 && allSheets.every((s) => Boolean(s.kpEnteredAt));

        if (allEntered) {
          const finalNote = `All ${allSheets.length} daily claim sheet(s) entered in KnowledgePro.`;
          await db
            .update(claimBatches)
            .set({
              status: 'ENTERED_IN_KP',
              kpEnteredBy: user.email,
              kpEnteredAt: now,
              lastComment: finalNote,
              updatedAt: now,
            })
            .where(eq(claimBatches.id, batchRow.id));

          await appendAuditLog({
            batchId: batchRow.id,
            actorEmail: user.email,
            actorRole: user.role,
            action: 'MARK_KP_ENTERED',
            fromStatus: 'READY_FOR_OFFICE',
            toStatus: 'ENTERED_IN_KP',
            comment: finalNote,
            rosterHash: batchRow.finalApprovalHash,
          });

          const activeRows = await db
            .select()
            .from(claimEntries)
            .where(
              and(
                eq(claimEntries.batchId, batchRow.id),
                ne(claimEntries.entryStatus, 'REMOVED_BY_APPROVER'),
                ne(claimEntries.entryStatus, 'REMOVED_POST_EVENT')
              )
            );
          const recipientSet = new Set<string>();
          for (const e of activeRows) {
            if (e.studentEmail?.trim()) recipientSet.add(e.studentEmail.trim().toLowerCase());
            if (e.submittedByEmail?.trim()) recipientSet.add(e.submittedByEmail.trim().toLowerCase());
          }
          await sendPortalEmail({
            batchId: batchRow.id,
            to: Array.from(recipientSet),
            subject: `[KP Entry Complete] ${batchRow.eventName} — Digital Student Copy Ready`,
            bodyPreview: `All daily claim sheets for ${batchRow.eventName} (${batchRow.batchCode}) have been entered in KnowledgePro. Contact your Club Lead or DoC Office for signed Student Copy PDFs.`,
          });
        } else {
          await db
            .update(claimBatches)
            .set({ lastComment: note, updatedAt: now })
            .where(eq(claimBatches.id, batchRow.id));
        }

        const remainingCount = allSheets.filter((s) => !s.kpEnteredAt).length;
        res.json({
          sheetCode: sheet.sheetCode,
          allEntered,
          remainingCount,
          batch: await enrichBatchById(batchRow.id, true),
        });
      } catch (error) {
        handleRouteError(res, error, 'Failed to mark daily sheet entered in KP');
      }
    }
  );

  // --- EXPORTS (STRICTLY ONE DATE PER CLAIM SHEET) ---
  app.get(
    '/api/batches/:id/export-xlsx',
    requireAuth,
    requireRoles('DOC_OFFICE_ADMIN', 'ASSOCIATE_HOD'),
    async (req, res) => {
      try {
        const batchRow = await findBatchByIdOrCode(req.params.id);
        if (!batchRow) {
          res.status(404).json({ error: 'Batch not found.' });
          return;
        }
        const batch = mapBatchRow(batchRow);
        const [club] = await db.select().from(clubs).where(eq(clubs.id, batch.clubId)).limit(1);
        const entries = (
          await db.select().from(claimEntries).where(eq(claimEntries.batchId, batch.id))
        ).map(mapEntryRow);
        const syncedSheets = await syncBatchDaySheets(batch.id);
        const activeDates = Array.from(
          new Set(
            entries
              .filter(
                (e) =>
                  e.entryStatus !== 'REMOVED_BY_APPROVER' &&
                  e.entryStatus !== 'REMOVED_POST_EVENT'
              )
              .map((e) => e.claimDate)
          )
        ).sort();

        const queryDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
        const querySheetId = typeof req.query.sheetId === 'string' ? req.query.sheetId.trim() : '';

        let targetSheet = querySheetId
          ? syncedSheets.find((s) => s.id === querySheetId || s.sheetCode === querySheetId)
          : queryDate
          ? syncedSheets.find((s) => s.claimDate === queryDate)
          : undefined;

        let targetDate = targetSheet?.claimDate ?? (queryDate || undefined);

        if (querySheetId && !targetSheet) {
          res.status(404).json({ error: 'Daily claim sheet not found for this batch.' });
          return;
        }

        if (!targetDate) {
          if (activeDates.length > 1) {
            res.status(400).json({
              error: `Multi-day batch cannot be exported into one combined workbook. Found ${activeDates.length} dates (${activeDates.join(', ')}). Pass ?date=YYYY-MM-DD or ?sheetId=... to export a single daily claim sheet.`,
              code: 'MULTIPLE_DATES_NOT_ALLOWED',
              dates: activeDates,
            });
            return;
          }
          targetDate = activeDates[0] ?? batch.eventStartDate;
          targetSheet = syncedSheets.find((s) => s.claimDate === targetDate);
        }

        const usersList = (await db.select().from(usersRoles)).map(mapUserRoleRow);
        const verifyUrl = `${getBaseUrl(req)}/verify/${batch.batchCode}`;

        const buf = await buildExcelWorkbookBuffer({
          batch,
          club: club ? { ...club, createdAt: club.createdAt.toISOString() } : undefined,
          entries,
          users: usersList,
          verifyUrl,
          claimDate: targetDate,
          daySheet: targetSheet
            ? {
                id: targetSheet.id,
                claimDate: targetSheet.claimDate,
                sheetCode: targetSheet.sheetCode,
                ipmApplicationNo: targetSheet.ipmApplicationNo,
              }
            : undefined,
        });

        await appendAuditLog({
          batchId: batch.id,
          actorEmail: req.user!.email,
          actorRole: req.user!.role,
          action: 'EXPORT_XLSX',
          fromStatus: batch.status,
          toStatus: batch.status,
          comment: `Downloaded single-date 13-column KP Excel for ${targetDate} (${targetSheet?.sheetCode ?? batch.batchCode}).`,
          rosterHash: batch.finalApprovalHash ?? batch.preApprovalHash,
        });

        const fileName = `${sanitizeFilename(batch.batchCode)}_${targetDate}_Claim_Sheet.xlsx`;
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
        res.send(buf);
      } catch (error) {
        handleRouteError(res, error, 'Excel export failed');
      }
    }
  );

  app.get(
    '/api/batches/:id/export-all-xlsx-zip',
    requireAuth,
    requireRoles('DOC_OFFICE_ADMIN', 'ASSOCIATE_HOD'),
    async (req, res) => {
      try {
        const batchRow = await findBatchByIdOrCode(req.params.id);
        if (!batchRow) {
          res.status(404).json({ error: 'Batch not found.' });
          return;
        }
        const batch = mapBatchRow(batchRow);
        const [club] = await db.select().from(clubs).where(eq(clubs.id, batch.clubId)).limit(1);
        const entries = (
          await db.select().from(claimEntries).where(eq(claimEntries.batchId, batch.id))
        ).map(mapEntryRow);
        const syncedSheets = await syncBatchDaySheets(batch.id);
        const daySheets = buildDaySheetsForEntries(syncedSheets, entries).filter(
          (s) => s.activeRows > 0
        );

        if (daySheets.length === 0) {
          res.status(400).json({ error: 'No active daily claim sheets to export.' });
          return;
        }

        const usersList = (await db.select().from(usersRoles)).map(mapUserRoleRow);
        const verifyUrl = `${getBaseUrl(req)}/verify/${batch.batchCode}`;
        const zip = new JSZip();

        for (const ds of daySheets) {
          const xlsxBuf = await buildExcelWorkbookBuffer({
            batch,
            club: club ? { ...club, createdAt: club.createdAt.toISOString() } : undefined,
            entries,
            users: usersList,
            verifyUrl,
            claimDate: ds.claimDate,
            daySheet: {
              id: ds.id,
              claimDate: ds.claimDate,
              sheetCode: ds.sheetCode,
              ipmApplicationNo: ds.ipmApplicationNo,
            },
          });
          zip.file(
            `${sanitizeFilename(batch.batchCode)}_${ds.claimDate}_Claim_Sheet.xlsx`,
            xlsxBuf
          );
        }

        const zipBuf = await zip.generateAsync({ type: 'nodebuffer' });

        await appendAuditLog({
          batchId: batch.id,
          actorEmail: req.user!.email,
          actorRole: req.user!.role,
          action: 'EXPORT_XLSX_ZIP',
          fromStatus: batch.status,
          toStatus: batch.status,
          comment: `Downloaded ZIP containing ${daySheets.length} separate single-date Excel claim sheets.`,
          rosterHash: batch.finalApprovalHash ?? batch.preApprovalHash,
        });

        const fileName = `${sanitizeFilename(batch.batchCode)}_Daily_Claim_Sheets.zip`;
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
        res.send(zipBuf);
      } catch (error) {
        handleRouteError(res, error, 'ZIP export failed');
      }
    }
  );

  app.get('/api/batches/:id/export-pdf', requireAuth, async (req, res) => {
    try {
      const batchRow = await findBatchByIdOrCode(req.params.id);
      if (!batchRow) {
        res.status(404).json({ error: 'Batch not found.' });
        return;
      }
      const batch = mapBatchRow(batchRow);
      if (!(await canViewBatch(req.user!, batch))) {
        res.status(403).json({ error: 'Not authorized to download this PDF.' });
        return;
      }

      const rawType = String(req.query.type || 'gate_pass');
      const allowedTypes: PdfExportType[] = [
        'claim_sheet',
        'pre_approval',
        'gate_pass',
        'office_cover',
        'student_copy',
      ];
      const type: PdfExportType = allowedTypes.includes(rawType as PdfExportType)
        ? (rawType as PdfExportType)
        : 'gate_pass';

      const isRestrictedDoc =
        type === 'office_cover' || type === 'claim_sheet' || type === 'pre_approval';
      if (
        isRestrictedDoc &&
        req.user!.role !== 'DOC_OFFICE_ADMIN' &&
        req.user!.role !== 'ASSOCIATE_HOD' &&
        req.user!.role !== 'FACULTY_COORDINATOR'
      ) {
        res.status(403).json({ error: 'Claim sheet and pre-approval PDFs with attendance % are restricted to staff and faculty.' });
        return;
      }

      const [club] = await db.select().from(clubs).where(eq(clubs.id, batch.clubId)).limit(1);
      const entries = (
        await db.select().from(claimEntries).where(eq(claimEntries.batchId, batch.id))
      ).map(mapEntryRow);
      const syncedSheets = await syncBatchDaySheets(batch.id);
      const studentRegNo = req.query.regNo ? String(req.query.regNo).trim() : undefined;

      const scopedActiveDates = Array.from(
        new Set(
          entries
            .filter(
              (e) =>
                e.entryStatus !== 'REMOVED_BY_APPROVER' &&
                e.entryStatus !== 'REMOVED_POST_EVENT' &&
                (!studentRegNo || e.regNo === studentRegNo)
            )
            .map((e) => e.claimDate)
        )
      ).sort();

      const queryDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
      const querySheetId = typeof req.query.sheetId === 'string' ? req.query.sheetId.trim() : '';

      let targetSheet = querySheetId
        ? syncedSheets.find((s) => s.id === querySheetId || s.sheetCode === querySheetId)
        : queryDate
        ? syncedSheets.find((s) => s.claimDate === queryDate)
        : undefined;

      let targetDate = targetSheet?.claimDate ?? (queryDate || undefined);

      if (querySheetId && !targetSheet) {
        res.status(404).json({ error: 'Daily claim sheet not found for this batch.' });
        return;
      }

      if (!targetDate) {
        if (scopedActiveDates.length > 1) {
          res.status(400).json({
            error: `One PDF claim sheet can contain only a single date. Found ${scopedActiveDates.length} dates (${scopedActiveDates.join(', ')}). Pass ?date=YYYY-MM-DD or ?sheetId=... to export a single date sheet.`,
            code: 'MULTIPLE_DATES_NOT_ALLOWED',
            dates: scopedActiveDates,
          });
          return;
        }
        targetDate = scopedActiveDates[0] ?? batch.eventStartDate;
        targetSheet = syncedSheets.find((s) => s.claimDate === targetDate);
      }

      const usersList = (await db.select().from(usersRoles)).map(mapUserRoleRow);
      const verifyUrl = `${getBaseUrl(req)}/verify/${batch.batchCode}`;

      const buf = await buildPdfBuffer({
        type,
        batch,
        club: club ? { ...club, createdAt: club.createdAt.toISOString() } : undefined,
        entries,
        users: usersList,
        verifyUrl,
        claimDate: targetDate,
        daySheet: targetSheet
          ? {
              id: targetSheet.id,
              claimDate: targetSheet.claimDate,
              sheetCode: targetSheet.sheetCode,
              ipmApplicationNo: targetSheet.ipmApplicationNo,
            }
          : undefined,
        studentRegNo,
      });

      if (isRestrictedDoc) {
        await appendAuditLog({
          batchId: batch.id,
          actorEmail: req.user!.email,
          actorRole: req.user!.role,
          action: 'EXPORT_PDF',
          fromStatus: batch.status,
          toStatus: batch.status,
          comment: `Downloaded ${type} PDF for ${targetDate} (${targetSheet?.sheetCode ?? batch.batchCode}).`,
        });
      }

      const fileName = `${sanitizeFilename(batch.batchCode)}_${targetDate}_${sanitizeFilename(type.toUpperCase())}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.send(buf);
    } catch (error) {
      handleRouteError(res, error, 'PDF export failed');
    }
  });

  // --- EMAIL LOGS & CRON DEADLINE SWEEP ---
  app.get(
    '/api/email-logs',
    requireAuth,
    requireRoles('DOC_OFFICE_ADMIN', 'ASSOCIATE_HOD'),
    async (_req, res) => {
      try {
        const rows = await db
          .select()
          .from(emailLogs)
          .orderBy(desc(emailLogs.sentAt))
          .limit(100);
        res.json({ logs: rows.map(mapEmailRow) });
      } catch (error) {
        handleRouteError(res, error, 'Failed to fetch email logs');
      }
    }
  );

  app.post('/api/cron/deadlines', async (req, res) => {
    try {
      const configuredSecret = process.env.CRON_SECRET?.trim();
      const authHeader = req.headers.authorization;
      const isCronSecret = configuredSecret && authHeader === `Bearer ${configuredSecret}`;

      if (!isCronSecret) {
        await new Promise<void>((resolve, reject) => {
          requireAuth(req, res, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
        if (!req.user || (req.user.role !== 'DOC_OFFICE_ADMIN' && req.user.role !== 'ASSOCIATE_HOD')) {
          if (!res.headersSent) {
            res.status(403).json({ error: 'Only Office Admin or Associate HoD can run deadline checks.' });
          }
          return;
        }
      }

      await ensureSeeded();
      const expired = await sweepExpiredBatches();
      res.json({
        checkedAt: new Date().toISOString(),
        expiredCount: expired.length,
        expiredBatchCodes: expired.map((b) => b.batchCode),
      });
    } catch (error) {
      if (!res.headersSent) {
        handleRouteError(res, error, 'Deadline sweep failed');
      }
    }
  });

  // --- VITE / STATIC SPA SERVING ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`DoC Claims Portal running on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Server boot error:', err);
  process.exit(1);
});
