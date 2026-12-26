import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import type { ClaimBatch, ClaimEntry, Club, UserRoleRecord } from '../src/lib/types.ts';
import { ACTIVITY_CATEGORY_LABELS, formatDateDDMMYYYY, toTitleCase } from '../src/lib/validation.ts';
import { formatIST } from '../src/lib/utils.ts';

export class MultipleDatesError extends Error {
  public readonly code = 'MULTIPLE_DATES_NOT_ALLOWED';
  public readonly status = 400;
  public readonly dates: string[];

  constructor(message: string, dates: string[]) {
    super(message);
    this.name = 'MultipleDatesError';
    this.dates = dates;
  }
}

export interface ExportDaySheetMeta {
  id?: string;
  claimDate: string;
  sheetCode: string;
  ipmApplicationNo: string | null;
}

export type PdfExportType =
  | 'claim_sheet'
  | 'pre_approval'
  | 'gate_pass'
  | 'office_cover'
  | 'student_copy';

function lookupName(users: UserRoleRecord[], email: string | null): string {
  if (!email) return '—';
  const match = users.find((u) => u.email.toLowerCase() === email.toLowerCase());
  return match ? `${match.fullName} (${match.email})` : email;
}

function assertSingleDateEntries(rows: ClaimEntry[], expectedDate?: string): void {
  const uniqueDates = Array.from(new Set(rows.map((e) => e.claimDate))).sort();
  if (uniqueDates.length > 1) {
    throw new MultipleDatesError(
      `One claim sheet can contain only a single date. Found ${uniqueDates.length} dates (${uniqueDates.join(', ')}). Export each date sheet individually.`,
      uniqueDates
    );
  }
  if (expectedDate && uniqueDates.length === 1 && uniqueDates[0] !== expectedDate) {
    throw new MultipleDatesError(
      `Claim sheet date mismatch: expected ${expectedDate} but found ${uniqueDates[0]}.`,
      uniqueDates
    );
  }
}

export async function buildExcelWorkbookBuffer(params: {
  batch: ClaimBatch;
  club: Club | undefined;
  entries: ClaimEntry[];
  users: UserRoleRecord[];
  verifyUrl: string;
  daySheet?: ExportDaySheetMeta;
  claimDate?: string;
}): Promise<Buffer> {
  const { batch, entries, verifyUrl, daySheet, claimDate } = params;
  const targetDate = daySheet?.claimDate ?? claimDate;

  // Filter active verified rows sorted by class_name ASC, reg_no ASC
  const activeAll = entries.filter(
    (e) => e.entryStatus !== 'REMOVED_BY_APPROVER' && e.entryStatus !== 'REMOVED_POST_EVENT'
  );
  const exportRows = (
    targetDate ? activeAll.filter((e) => e.claimDate === targetDate) : activeAll
  ).sort((a, b) => {
    if (a.claimDate !== b.claimDate) return a.claimDate.localeCompare(b.claimDate);
    if (a.className !== b.className) return a.className.localeCompare(b.className);
    return a.regNo.localeCompare(b.regNo);
  });

  // Hard server-side invariant: a single Excel workbook can NEVER contain two dates
  assertSingleDateEntries(exportRows, targetDate);

  const resolvedDate = targetDate ?? exportRows[0]?.claimDate ?? batch.eventStartDate;
  const sheetCode = daySheet?.sheetCode ?? `${batch.batchCode}-D1`;
  const ipmLabel = daySheet
    ? daySheet.ipmApplicationNo ?? 'PENDING'
    : batch.ipmApplicationNo ?? 'PENDING';

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'DoC Yellow Form & Co-Curricular Claims Portal';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Excel Format', {
    views: [{ showGridLines: true }],
  });

  // Explicit column widths matching 13 columns A-M
  sheet.columns = [
    { key: 'A', width: 8 },
    { key: 'B', width: 14 },
    { key: 'C', width: 26 },
    { key: 'D', width: 15 },
    { key: 'E', width: 14 },
    { key: 'F', width: 17 },
    { key: 'G', width: 17 },
    { key: 'H', width: 17 },
    { key: 'I', width: 17 },
    { key: 'J', width: 17 },
    { key: 'K', width: 17 },
    { key: 'L', width: 22 },
    { key: 'M', width: 20 },
  ];

  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF000000' } },
    left: { style: 'thin', color: { argb: 'FF000000' } },
    bottom: { style: 'thin', color: { argb: 'FF000000' } },
    right: { style: 'thin', color: { argb: 'FF000000' } },
  };

  // Row 1: Merged A1:M1 Yellow banner — explicit single date, sheet code, and IPM App No.
  sheet.mergeCells('A1:M1');
  const titleCell = sheet.getCell('A1');
  titleCell.value = `${batch.eventName.toUpperCase()} — ${formatDateDDMMYYYY(resolvedDate)} | SHEET: ${sheetCode} | APPLICATION NO. ${ipmLabel}`;
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF000000' } };
  titleCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFFFFF00' },
  };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  sheet.getRow(1).height = 34;
  for (let c = 1; c <= 13; c++) {
    sheet.getCell(1, c).border = thinBorder;
  }

  // Row 2: Exact 13-column headers (F2:K2 merged)
  sheet.getCell('A2').value = 'Sl No';
  sheet.getCell('B2').value = 'Reg No';
  sheet.getCell('C2').value = 'Student name';
  sheet.getCell('D2').value = 'Class Name';
  sheet.getCell('E2').value = 'Date';
  sheet.mergeCells('F2:K2');
  sheet.getCell('F2').value =
    'Write Absent Hours in the Boxes below (Eg:Period9_45AM,Period10_45AM,Period11_45AM,Period7AM,Period8AM,Period9AM etc..)';
  sheet.getCell('L2').value = 'Current Percentage (without Claims)';
  sheet.getCell('M2').value = 'Attendance with Claims';

  sheet.getRow(2).height = 46;
  for (let c = 1; c <= 13; c++) {
    const cell = sheet.getCell(2, c);
    cell.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF000000' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = thinBorder;
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF3F4F6' },
    };
  }

  let rowIdx = 3;
  const formattedSheetDate = formatDateDDMMYYYY(resolvedDate);
  exportRows.forEach((entry, idx) => {
    const row = sheet.getRow(rowIdx);
    row.height = 22;

    row.getCell(1).value = idx + 1;
    // Explicit text strings for Reg No and Date so Excel never alters them
    const regCell = row.getCell(2);
    regCell.value = String(entry.regNo);
    regCell.numFmt = '@';

    row.getCell(3).value = toTitleCase(entry.studentName);
    row.getCell(4).value = entry.className.trim().toUpperCase();

    const dateCell = row.getCell(5);
    dateCell.value = formattedSheetDate;
    dateCell.numFmt = '@';

    // F..K up to 6 periods left-to-right
    for (let pIdx = 0; pIdx < 6; pIdx++) {
      row.getCell(6 + pIdx).value = entry.periods[pIdx] ?? '';
    }

    const withoutCell = row.getCell(12);
    withoutCell.value = Number(entry.attendanceWithoutClaims.toFixed(2));
    withoutCell.numFmt = '0.00';

    const withCell = row.getCell(13);
    withCell.value = Number(entry.attendanceWithClaims.toFixed(2));
    withCell.numFmt = '0.00';

    for (let c = 1; c <= 13; c++) {
      const cell = row.getCell(c);
      cell.font = { name: 'Calibri', size: 11, color: { argb: 'FF000000' } };
      cell.border = thinBorder;
      cell.alignment = {
        horizontal: c === 3 ? 'left' : 'center',
        vertical: 'middle',
      };
    }

    if (entry.attendanceWithoutClaims < 75) {
      withoutCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFFEE2E2' },
      };
      withoutCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF991B1B' } };
    }

    rowIdx += 1;
  });

  // Footer Row N+2
  const noteRowIdx = rowIdx + 1;
  sheet.mergeCells(`A${noteRowIdx}:M${noteRowIdx}`);
  const noteCell = sheet.getCell(`A${noteRowIdx}`);
  noteCell.value =
    'Note: a) Other formats will not be accepted at the submissions offices   b) The claim entry status must be verified before publishing the mid-sem and end-sem hall tickets.   c) Strictly one date per claim sheet.';
  noteCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF1F2937' } };
  noteCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  sheet.getRow(noteRowIdx).height = 24;

  // Digital Verification Strip Row N+3
  const verifyRowIdx = noteRowIdx + 1;
  sheet.mergeCells(`A${verifyRowIdx}:M${verifyRowIdx}`);
  const verifyCell = sheet.getCell(`A${verifyRowIdx}`);
  verifyCell.value = `Digitally Approved via DoC Claims Portal | Sheet: ${sheetCode} (${formattedSheetDate}) | L1: ${batch.l1PreApprovedBy ?? '—'} (${formatIST(batch.l1PreApprovedAt)}) | L2: ${batch.l2PreApprovedBy ?? '—'} (${formatIST(batch.l2PreApprovedAt)}) | Post: ${batch.postVerifiedBy ?? '—'} (${formatIST(batch.postVerifiedAt)}) | Verify: ${verifyUrl}`;
  verifyCell.font = { name: 'Calibri', size: 9, color: { argb: 'FF0B2545' } };
  verifyCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFEEF3F9' },
  };
  verifyCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  sheet.getRow(verifyRowIdx).height = 26;

  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out);
}

export async function buildPdfBuffer(params: {
  type: PdfExportType;
  batch: ClaimBatch;
  club: Club | undefined;
  entries: ClaimEntry[];
  users: UserRoleRecord[];
  verifyUrl: string;
  daySheet?: ExportDaySheetMeta;
  claimDate?: string;
  studentRegNo?: string;
}): Promise<Buffer> {
  const { type: rawType, batch, club, entries, users, verifyUrl, daySheet, claimDate, studentRegNo } = params;
  // Alias legacy office_cover to claim_sheet
  const type = rawType === 'office_cover' ? 'claim_sheet' : rawType;
  const targetDate = daySheet?.claimDate ?? claimDate;

  const activeAll = entries.filter(
    (e) =>
      e.entryStatus !== 'REMOVED_BY_APPROVER' &&
      e.entryStatus !== 'REMOVED_POST_EVENT' &&
      (!studentRegNo || e.regNo === studentRegNo)
  );
  const activeEntries = (
    targetDate ? activeAll.filter((e) => e.claimDate === targetDate) : activeAll
  ).sort((a, b) => {
    if (a.claimDate !== b.claimDate) return a.claimDate.localeCompare(b.claimDate);
    if (a.className !== b.className) return a.className.localeCompare(b.className);
    return a.regNo.localeCompare(b.regNo);
  });

  // Hard server-side invariant: a single PDF claim sheet / gate pass / pre-approval can NEVER mix two dates
  assertSingleDateEntries(activeEntries, targetDate);

  const resolvedDate = targetDate ?? activeEntries[0]?.claimDate ?? batch.eventStartDate;
  const sheetCode = daySheet?.sheetCode ?? `${batch.batchCode}-D1`;
  const ipmLabel = daySheet
    ? daySheet.ipmApplicationNo ?? 'Pending Physical Pickup'
    : batch.ipmApplicationNo ?? 'Pending Physical Pickup';

  const qrPng = await QRCode.toBuffer(verifyUrl, {
    type: 'png',
    width: 140,
    margin: 1,
    color: { dark: '#0B2545', light: '#FFFFFF' },
  });

  const showAttendance = type === 'claim_sheet' || type === 'pre_approval';

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 42 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const navy = '#0B2545';
    const gold = '#EAB308';
    const slate = '#475569';
    const border = '#CBD5E1';

    // Top Institutional Header Band
    doc.rect(42, 40, 511, 64).fill(navy);
    doc.rect(42, 100, 511, 4).fill(gold);

    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(13).text('CHRIST (Deemed to be University)', 56, 52);
    doc.font('Helvetica').fontSize(9.5).fillColor('#CBD5E1').text('Department of Commerce · Bangalore Central Campus', 56, 70);

    const docHeading =
      type === 'gate_pass'
        ? 'DAILY PRE-APPROVAL GATE PASS'
        : type === 'pre_approval'
        ? 'DAILY PRE-APPROVAL CLAIM SHEET'
        : type === 'student_copy'
        ? 'DIGITAL STUDENT COPY RECEIPT'
        : 'DAILY CLAIM SHEET (DOC OFFICE)';

    doc.fillColor('#FEF9C3').font('Helvetica-Bold').fontSize(9.5).text(docHeading, 310, 62, {
      width: 230,
      align: 'right',
    });

    // Metadata + Live QR Section
    doc.y = 122;
    doc.rect(42, 120, 390, 124).strokeColor(border).lineWidth(0.75).stroke();
    doc.rect(444, 120, 109, 124).strokeColor(border).lineWidth(0.75).stroke();

    doc.image(qrPng, 456, 130, { width: 85, height: 85 });
    doc
      .fillColor(navy)
      .font('Helvetica-Bold')
      .fontSize(7)
      .text('SCAN TO VERIFY LIVE', 446, 222, { width: 105, align: 'center' });

    const leftX = 54;
    doc.fillColor(navy).font('Helvetica-Bold').fontSize(13).text(batch.eventName, leftX, 131, { width: 365 });
    doc
      .fillColor(slate)
      .font('Helvetica')
      .fontSize(8.8)
      .text(`${club?.name ?? 'DoC Club'} · ${ACTIVITY_CATEGORY_LABELS[batch.activityType] ?? batch.activityType}`, leftX, 149);

    doc.font('Helvetica-Bold').fontSize(8.4).fillColor('#0F172A');
    doc.text(`Claim Sheet Date: ${formatDateDDMMYYYY(resolvedDate)}`, leftX, 168);
    doc.text(`Sheet Code: ${sheetCode}`, leftX + 185, 168);
    doc.text(`Parent Batch: ${batch.batchCode}`, leftX, 183);
    doc.text(`IPM Application No.: ${ipmLabel}`, leftX + 185, 183);
    doc.text(`Status: ${batch.status.replace(/_/g, ' ')}`, leftX, 198);
    doc.text(`Active Rows: ${activeEntries.length}`, leftX + 185, 198);
    doc.font('Helvetica').fontSize(8).fillColor(slate).text(`Purpose: ${batch.purpose}`, leftX, 214, { width: 365 });

    // Digital Verification Chain Box (No Signature Images!)
    const chainTop = 256;
    doc.rect(42, chainTop, 511, 78).fill('#F8FAFC').strokeColor(border).lineWidth(0.75).stroke();
    doc
      .fillColor(navy)
      .font('Helvetica-Bold')
      .fontSize(8.8)
      .text('IDENTITY-BOUND DIGITAL VERIFICATION (SINGLE DATE CLAIM SHEET)', 54, chainTop + 10);

    doc.font('Helvetica').fontSize(8.2).fillColor('#0F172A');
    doc.text(`L1 Faculty Coordinator:  ${lookupName(users, batch.l1PreApprovedBy)}  ·  ${formatIST(batch.l1PreApprovedAt)}`, 54, chainTop + 26);
    doc.text(`L2 Associate HoD:        ${lookupName(users, batch.l2PreApprovedBy)}  ·  ${formatIST(batch.l2PreApprovedAt)}`, 54, chainTop + 39);
    doc.text(`Post-Event Verification: ${lookupName(users, batch.postVerifiedBy)}  ·  ${formatIST(batch.postVerifiedAt)}`, 54, chainTop + 52);
    doc.text(`Entered in KP By:        ${lookupName(users, batch.kpEnteredBy)}  ·  ${formatIST(batch.kpEnteredAt)}`, 54, chainTop + 64);

    // SHA-256 Hash Strip
    const hashVal = batch.finalApprovalHash ?? batch.preApprovalHash ?? 'NOT YET SEALED';
    doc
      .fillColor(slate)
      .font('Courier')
      .fontSize(7.5)
      .text(`SHA-256 Roster Seal: ${hashVal}`, 42, 344, { width: 511 });
    doc.font('Helvetica').fontSize(7.5).text(`Verification URL: ${verifyUrl}`, 42, 356, { width: 511 });

    // Table Header (Two DISTINCT attendance columns when showAttendance is true)
    let y = 378;
    const rowHeight = 24;

    const drawHeader = (curY: number) => {
      doc.rect(42, curY, 511, 28).fill(navy);
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.4);
      if (showAttendance) {
        doc.text('Reg No', 48, curY + 9, { width: 48 });
        doc.text('Student Name', 98, curY + 9, { width: 102 });
        doc.text('Class', 202, curY + 9, { width: 54 });
        doc.text('Date', 258, curY + 9, { width: 52 });
        doc.text('Approved Periods', 312, curY + 9, { width: 104 });
        doc.text('Without\nClaims (%)', 418, curY + 5, { width: 64, align: 'right' });
        doc.text('With\nClaims (%)', 484, curY + 5, { width: 62, align: 'right' });
      } else {
        doc.text('Reg No', 48, curY + 9, { width: 55 });
        doc.text('Student Name', 105, curY + 9, { width: 120 });
        doc.text('Class', 228, curY + 9, { width: 65 });
        doc.text('Date', 295, curY + 9, { width: 62 });
        doc.text('Approved Periods', 360, curY + 9, { width: 185 });
      }
      return curY + 28;
    };

    y = drawHeader(y);

    for (const entry of activeEntries) {
      if (y > 748) {
        doc.addPage();
        y = drawHeader(48);
      }
      doc.rect(42, y, 511, rowHeight).strokeColor('#E2E8F0').lineWidth(0.5).stroke();
      if (showAttendance) {
        doc.fillColor('#0F172A').font('Courier').fontSize(7.3).text(entry.regNo, 48, y + 8, { width: 48 });
        doc.font('Helvetica').fontSize(7.3).text(toTitleCase(entry.studentName), 98, y + 8, { width: 102 });
        doc.text(entry.className, 202, y + 8, { width: 54 });
        doc.font('Courier').text(formatDateDDMMYYYY(entry.claimDate), 258, y + 8, { width: 52 });
        doc.font('Helvetica').fontSize(6.6).text(entry.periods.join(', '), 312, y + 6, { width: 104 });

        const below75 = entry.attendanceWithoutClaims < 75;
        doc
          .fillColor(below75 ? '#991B1B' : '#0F172A')
          .font(below75 ? 'Courier-Bold' : 'Courier')
          .fontSize(7.5)
          .text(`${entry.attendanceWithoutClaims.toFixed(1)}%${below75 ? ' (<75)' : ''}`, 418, y + 8, {
            width: 64,
            align: 'right',
          });
        doc
          .fillColor('#0F172A')
          .font('Courier')
          .fontSize(7.5)
          .text(`${entry.attendanceWithClaims.toFixed(1)}%`, 484, y + 8, {
            width: 62,
            align: 'right',
          });
      } else {
        doc.fillColor('#0F172A').font('Courier').fontSize(7.8).text(entry.regNo, 48, y + 8, { width: 55 });
        doc.font('Helvetica').fontSize(7.8).text(toTitleCase(entry.studentName), 105, y + 8, { width: 120 });
        doc.text(entry.className, 228, y + 8, { width: 65 });
        doc.font('Courier').text(formatDateDDMMYYYY(entry.claimDate), 295, y + 8, { width: 62 });
        doc.font('Helvetica').fontSize(7.2).text(entry.periods.join(', '), 360, y + 6, { width: 185 });
      }
      y += rowHeight;
    }

    if (activeEntries.length === 0) {
      doc.rect(42, y, 511, 26).strokeColor('#E2E8F0').stroke();
      doc.fillColor(slate).font('Helvetica').fontSize(8.5).text('No active approved rows on this date sheet.', 54, y + 9);
    }

    // Footer disclaimer
    const footerY = Math.min(785, Math.max(y + 20, 740));
    doc
      .fillColor(slate)
      .font('Helvetica-Oblique')
      .fontSize(7.3)
      .text(
        type === 'gate_pass' || type === 'student_copy'
          ? 'Notice: Attendance percentages are intentionally masked on this document. Scan the QR code to confirm live approval status.'
          : 'DoC Yellow Form & Co-Curricular Claims Portal · Strictly one date per claim sheet · Generated server-side with SHA-256 verification.',
        42,
        footerY,
        { width: 511, align: 'center' }
      );

    doc.end();
  });
}
