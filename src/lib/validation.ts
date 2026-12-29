import { z } from 'zod';
import {
  ALL_PERIODS,
  MORNING_PERIODS,
  MORNING_SHIFT_LABEL,
  PERIOD_LABELS,
  PERIOD_RANGE_LABELS,
  REGULAR_PERIODS,
  REGULAR_SHIFT_LABEL,
} from './constants';

export {
  ALL_PERIODS,
  MORNING_PERIODS,
  MORNING_SHIFT_LABEL,
  PERIOD_LABELS,
  PERIOD_RANGE_LABELS,
  REGULAR_PERIODS,
  REGULAR_SHIFT_LABEL,
};

export const CHRIST_EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@christuniversity\.in$/i;
export const REG_NO_REGEX = /^[0-9]{7}$/;
export const IPM_APP_NO_REGEX = /^[0-9]{7}$/;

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

export const christEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(CHRIST_EMAIL_REGEX, 'Only @christuniversity.in accounts are permitted.');

export const ipmApplicationNoSchema = z
  .string()
  .trim()
  .regex(IPM_APP_NO_REGEX, 'Yellow Form (IPM) Application No. must be exactly 7 digits (e.g. 2604792)');

export const createBatchSchema = z.object({
  clubId: z.string().min(1, 'Select a club'),
  eventName: z.string().trim().min(3, 'Event name must be at least 3 characters').max(120),
  purpose: z.string().trim().min(5, 'Provide a concise purpose').max(500),
  claimDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
  ipmApplicationNo: ipmApplicationNoSchema,
});

export const entryInputSchema = z
  .object({
    regNo: z.string().trim().regex(REG_NO_REGEX, 'Register No. must be exactly 7 digits'),
    studentName: z.string().trim().min(2, 'Enter student name').max(100),
    className: z.string().trim().min(3, 'Select a valid DoC class code').max(20),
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
    attendanceWithoutClaims: z.coerce.number().min(0).max(100),
    attendanceWithClaims: z.coerce.number().min(0).max(100),
    periods: z
      .array(z.enum(ALL_PERIODS))
      .min(1, 'Select at least 1 period')
      .max(6, 'Maximum 6 periods per student-day'),
  })
  .refine((d) => d.attendanceWithClaims >= d.attendanceWithoutClaims, {
    message: 'Attendance with claims must be ≥ attendance without claims',
    path: ['attendanceWithClaims'],
  });

export const teamJoinEntrySchema = z
  .object({
    regNo: z.string().trim().regex(REG_NO_REGEX, 'Register No. must be exactly 7 digits'),
    studentName: z.string().trim().min(2, 'Enter student name').max(100),
    className: z.string().trim().min(3, 'Select a valid DoC class code').max(20),
    attendanceWithoutClaims: z.coerce
      .number()
      .min(0, 'Must be between 0 and 100')
      .max(100, 'Must be between 0 and 100'),
    attendanceWithClaims: z.coerce
      .number()
      .min(0, 'Must be between 0 and 100')
      .max(100, 'Must be between 0 and 100'),
    periods: z
      .array(z.enum(ALL_PERIODS))
      .min(1, 'Select at least 1 period')
      .max(6, 'Maximum 6 periods per student-day')
      .refine((arr) => new Set(arr).size === arr.length, {
        message: 'Duplicate period codes are not allowed',
      })
      .optional(),
    // Legacy compatibility: server ignores client claimDate and always stamps targetSheet.claimDate
    dateSelections: z
      .array(
        z.object({
          claimDate: z.string().optional(),
          periods: z
            .array(z.enum(ALL_PERIODS))
            .min(1, 'Select at least 1 period')
            .max(6, 'Maximum 6 periods per student-day')
            .refine((arr) => new Set(arr).size === arr.length, {
              message: 'Duplicate period codes are not allowed',
            }),
        })
      )
      .optional(),
  })
  .refine((d) => (d.periods && d.periods.length > 0) || (d.dateSelections && d.dateSelections.length > 0), {
    message: 'Select at least 1 period',
    path: ['periods'],
  })
  .refine((d) => d.attendanceWithClaims >= d.attendanceWithoutClaims, {
    message: 'Attendance with claims must be ≥ attendance without claims',
    path: ['attendanceWithClaims'],
  });

export const teamJoinSubmissionSchema = z.object({
  sheetCode: z.string().trim().optional(),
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

export function parseDateFlexible(raw: unknown): string | null {
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    const iso = `${raw.getUTCFullYear()}-${String(raw.getUTCMonth() + 1).padStart(2, '0')}-${String(
      raw.getUTCDate()
    ).padStart(2, '0')}`;
    return isValidCalendarDate(iso) ? iso : null;
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Excel 1900 serial date (epoch 1899-12-30 UTC handles Excel leap-year offset)
    if (raw >= 25000 && raw <= 80000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(raw) * 86400000);
      const iso = dt.toISOString().slice(0, 10);
      return isValidCalendarDate(iso) ? iso : null;
    }
    return null;
  }

  let value = String(raw ?? '').trim();
  if (!value) return null;

  // Strip trailing time part (e.g. "2026-11-24T00:00:00.000Z" or "24/11/26 09:00")
  if (/^\d{4}[./-]\d{1,2}[./-]\d{1,2}[T\s]/.test(value)) {
    value = value.split(/[T\s]/)[0];
  } else if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\s+\d{1,2}:\d{2}/.test(value)) {
    value = value.split(/\s+/)[0];
  }

  // Excel serial number passed as text
  if (/^\d{5}(\.\d+)?$/.test(value)) {
    const serial = Number(value);
    if (serial >= 25000 && serial <= 80000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000);
      const iso = dt.toISOString().slice(0, 10);
      return isValidCalendarDate(iso) ? iso : null;
    }
  }

  // YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD
  const ymd = /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/.exec(value);
  if (ymd) {
    const iso = `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
    return isValidCalendarDate(iso) ? iso : null;
  }

  // DD.MM.YYYY / DD/MM/YYYY / DD-MM-YYYY or 2-digit year DD/MM/YY
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/.exec(value);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const rawYear = dmy[3];
    const year =
      rawYear.length === 2
        ? String(Number(rawYear) <= 69 ? 2000 + Number(rawYear) : 1900 + Number(rawYear))
        : rawYear;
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
