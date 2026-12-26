import { z } from 'zod';

export const CHRIST_EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@christuniversity\.in$/i;
export const REG_NO_REGEX = /^[0-9]{7}$/;
export const IPM_APP_NO_REGEX = /^[0-9]{7}$/;

export const MORNING_PERIODS = [
  'Period7AM',
  'Period8AM',
  'Period9AM',
  'Period10AM',
  'Period11AM',
  'Period12PM',
] as const;

export const REGULAR_PERIODS = [
  'Period9_45AM',
  'Period10_45AM',
  'Period11_45AM',
  'Period12_45PM',
  'Period1_45PM',
  'Period2_45PM',
  'Period3_45PM',
] as const;

export const ALL_PERIODS = [...MORNING_PERIODS, ...REGULAR_PERIODS] as const;

export const PERIOD_LABELS: Record<string, string> = {
  Period7AM: '7:00 AM',
  Period8AM: '8:00 AM',
  Period9AM: '9:00 AM',
  Period10AM: '10:00 AM',
  Period11AM: '11:00 AM',
  Period12PM: '12:00 PM',
  Period9_45AM: '9:45 AM',
  Period10_45AM: '10:45 AM',
  Period11_45AM: '11:45 AM',
  Period12_45PM: '12:45 PM',
  Period1_45PM: '1:45 PM',
  Period2_45PM: '2:45 PM',
  Period3_45PM: '3:45 PM',
};

export const DOC_CLASS_CODES = [
  '1BCOMA',
  '1BCOMB',
  '1BCOMC',
  '1BCOMAFA',
  '1BCOMF&A',
  '1BCOMH',
  '1BCOMIF',
  '1BCOMSP',
  '2BCOMA',
  '2BCOMB',
  '2BCOMAFA',
  '2BCOMF&A',
  '2BCOMH',
  '2BCOMIF',
  '3BCOMA',
  '3BCOMB',
  '3BCOMAFA',
  '3BCOMF&A',
  '3BCOMH',
  '3BCOMIF',
  '4BCOMA',
  '4BCOMB',
  '4BCOMAFA',
  '4BCOMF&A',
  '4BCOMH',
  '4BCOMIF',
  '5BCOMAFA',
  '5BCOMH',
  '6BCOMAFA',
  '6BCOMH',
  '2MCOM',
  '4MCOM',
] as const;

export const EVENT_ROLES = [
  'Organizing Committee',
  'Logistics',
  'Hospitality',
  'Media & Design',
  'Technical Desk',
  'Volunteer',
  'Participant',
] as const;

export const ACTIVITY_CATEGORY_LABELS: Record<string, string> = {
  CO_CURRICULAR: 'Co-Curricular',
  EXTRA_CURRICULAR: 'Extra Curricular',
  DEPARTMENTAL_ACTIVITIES: 'Departmental Activities',
};

export const christEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(CHRIST_EMAIL_REGEX, 'Only @christuniversity.in accounts are permitted.');

export const ipmApplicationNoSchema = z
  .string()
  .trim()
  .regex(IPM_APP_NO_REGEX, 'IPM Application No. must be exactly 7 digits (e.g. 2604792)');

export const createBatchDaySheetSchema = z.object({
  claimDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
  ipmApplicationNo: ipmApplicationNoSchema,
});

export const createBatchSchema = z
  .object({
    clubId: z.string().min(1, 'Select a club'),
    eventName: z.string().trim().min(3, 'Event name must be at least 3 characters').max(120),
    activityType: z.enum(['CO_CURRICULAR', 'EXTRA_CURRICULAR', 'DEPARTMENTAL_ACTIVITIES']),
    purpose: z.string().trim().min(5, 'Provide a concise purpose').max(500),
    additionalDetails: z.string().trim().max(1000).optional().nullable(),
    eventStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
    eventEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
    daySheets: z
      .array(createBatchDaySheetSchema)
      .min(1, 'Enter a 7-digit Yellow Form Application No. for each event date'),
  })
  .superRefine((data, ctx) => {
    if (data.eventEndDate < data.eventStartDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'End date must be on or after the start date',
        path: ['eventEndDate'],
      });
      return;
    }

    const expectedDates = enumerateDates(data.eventStartDate, data.eventEndDate);
    if (expectedDates.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid event date range',
        path: ['eventStartDate'],
      });
      return;
    }

    const expectedSet = new Set(expectedDates);
    const seenDates = new Set<string>();
    const seenIpms = new Map<string, string>();

    data.daySheets.forEach((ds, idx) => {
      if (!expectedSet.has(ds.claimDate)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Date ${ds.claimDate} is outside the event range (${data.eventStartDate} to ${data.eventEndDate}).`,
          path: ['daySheets', idx, 'claimDate'],
        });
      }
      if (seenDates.has(ds.claimDate)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate day sheet entry for date ${ds.claimDate}.`,
          path: ['daySheets', idx, 'claimDate'],
        });
      }
      seenDates.add(ds.claimDate);

      const prevDate = seenIpms.get(ds.ipmApplicationNo);
      if (prevDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Application No. ${ds.ipmApplicationNo} is duplicated across ${formatDateDDMMYYYY(prevDate)} and ${formatDateDDMMYYYY(ds.claimDate)}. Each date requires a unique 7-digit number.`,
          path: ['daySheets', idx, 'ipmApplicationNo'],
        });
      } else {
        seenIpms.set(ds.ipmApplicationNo, ds.claimDate);
      }
    });

    const missingDates = expectedDates.filter((d) => !seenDates.has(d));
    if (missingDates.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Missing 7-digit Yellow Form Application No. for date(s): ${missingDates.map(formatDateDDMMYYYY).join(', ')}.`,
        path: ['daySheets'],
      });
    }
  });

export const entryInputSchema = z
  .object({
    regNo: z.string().trim().regex(REG_NO_REGEX, 'Register No. must be exactly 7 digits'),
    studentName: z.string().trim().min(2, 'Enter student name').max(100),
    studentEmail: z
      .string()
      .trim()
      .toLowerCase()
      .regex(CHRIST_EMAIL_REGEX, 'Email must end with @christuniversity.in')
      .optional()
      .nullable()
      .or(z.literal('')),
    className: z.string().trim().min(3, 'Select a valid DoC class code').max(20),
    roleInEvent: z.string().trim().min(2).max(50).default('Volunteer'),
    claimDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid claim date'),
    periods: z
      .array(z.enum(ALL_PERIODS))
      .min(1, 'Select at least 1 period')
      .max(6, 'Maximum 6 periods per student-day'),
    attendanceWithoutClaims: z.coerce
      .number()
      .min(0, 'Must be between 0 and 100')
      .max(100, 'Must be between 0 and 100'),
    attendanceWithClaims: z.coerce
      .number()
      .min(0, 'Must be between 0 and 100')
      .max(100, 'Must be between 0 and 100'),
  })
  .refine((d) => d.attendanceWithClaims >= d.attendanceWithoutClaims, {
    message: 'Attendance with claims must be greater than or equal to current attendance',
    path: ['attendanceWithClaims'],
  });

export const selfEntrySchema = z
  .object({
    regNo: z.string().trim().regex(REG_NO_REGEX, 'Register No. must be exactly 7 digits'),
    studentName: z.string().trim().min(2, 'Enter your full name').max(100),
    className: z.string().trim().min(3, 'Select your class code').max(20),
    roleInEvent: z.string().trim().min(2).max(50).default('Volunteer'),
    attendanceWithoutClaims: z.coerce.number().min(0).max(100),
    attendanceWithClaims: z.coerce.number().min(0).max(100),
    dateSelections: z
      .array(
        z.object({
          claimDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          periods: z.array(z.enum(ALL_PERIODS)).min(1).max(6),
        })
      )
      .min(1, 'Select at least one date and period'),
  })
  .refine((d) => d.attendanceWithClaims >= d.attendanceWithoutClaims, {
    message: 'Attendance with claims must be ≥ attendance without claims',
    path: ['attendanceWithClaims'],
  });

export const teamJoinDateSelectionSchema = z.object({
  claimDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid claim date format'),
  periods: z
    .array(z.enum(ALL_PERIODS))
    .min(1, 'Select at least 1 period')
    .max(6, 'Maximum 6 periods per student-day')
    .refine((arr) => new Set(arr).size === arr.length, {
      message: 'Duplicate period codes are not allowed for the same date',
    }),
});

export const teamJoinEntrySchema = z
  .object({
    regNo: z.string().trim().regex(REG_NO_REGEX, 'Register No. must be exactly 7 digits'),
    studentName: z.string().trim().min(2, 'Enter student name').max(100),
    studentEmail: z
      .string()
      .trim()
      .toLowerCase()
      .regex(CHRIST_EMAIL_REGEX, 'Teammate email must end with @christuniversity.in')
      .optional()
      .nullable()
      .or(z.literal('')),
    className: z.string().trim().min(3, 'Select a valid DoC class code').max(20),
    roleInEvent: z.string().trim().min(2).max(50).default('Volunteer'),
    attendanceWithoutClaims: z.coerce
      .number()
      .min(0, 'Must be between 0 and 100')
      .max(100, 'Must be between 0 and 100'),
    attendanceWithClaims: z.coerce
      .number()
      .min(0, 'Must be between 0 and 100')
      .max(100, 'Must be between 0 and 100'),
    dateSelections: z
      .array(teamJoinDateSelectionSchema)
      .min(1, 'Select at least one date and period'),
  })
  .refine((d) => d.attendanceWithClaims >= d.attendanceWithoutClaims, {
    message: 'Attendance with claims must be ≥ attendance without claims',
    path: ['attendanceWithClaims'],
  });

export const teamJoinSubmissionSchema = z.object({
  entries: z
    .array(teamJoinEntrySchema)
    .min(1, 'Add at least 1 team member row')
    .max(100, 'Maximum 100 member rows per submission'),
});


export function formatDateDDMMYYYY(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export function parseDateFlexible(raw: string): string | null {
  const value = String(raw || '').trim();
  if (!value) return null;

  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return isValidCalendarDate(value) ? value : null;
  }

  // DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(value);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3];
    const iso = `${year}-${month}-${day}`;
    return isValidCalendarDate(iso) ? iso : null;
  }

  return null;
}

function isValidCalendarDate(iso: string): boolean {
  const [y, m, d] = iso.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function enumerateDates(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  let cur = start;
  let guard = 0;
  while (cur <= end && guard < 31) {
    dates.push(cur.toISOString().slice(0, 10));
    cur = new Date(cur.getTime() + 86400000);
    guard += 1;
  }
  return dates;
}

export function normalizeClassCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function toTitleCase(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1).toLowerCase() : ''))
    .join(' ');
}

export function computePostDeadlineIso(endDate: string): string {
  // event_end_date + 3 days at 23:59:59 IST (+05:30)
  const [y, m, d] = endDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 3, 23 - 5, 59 - 30, 59));
  return dt.toISOString();
}
