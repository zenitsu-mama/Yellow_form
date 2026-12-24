# 02 — Technical Requirements Document (TRD)

**Project Name:** DoC Yellow Form & Co-Curricular Claims Portal  
**Tech Stack:** Next.js 15 (App Router, TypeScript) + Tailwind CSS + shadcn/ui + Supabase (PostgreSQL + Google OAuth) + Vercel (₹0 Free Tier)  

---

## 1. System Architecture
```text
[Browser / Mobile]  ──(HTTPS)──▶  [Next.js 15 App Router on Vercel (Hobby Free)]
                                         │
                  ┌──────────────────────┼──────────────────────┐
                  ▼                      ▼                      ▼
       [Supabase Auth (Google)]  [Supabase PostgreSQL]   [Resend / Nodemailer]
       Domain: @christuniversity.in  + Row-Level Security    Transactional Emails
                                     + SHA-256 Triggers      (Approval & Alerts)
                                         │
                                  [Server-Side Generators]
                                  ├─ ExcelJS (.xlsx 13-col exact template)
                                  └─ @react-pdf/renderer + qrcode (PDF + Gate Pass)
```

---

## 2. Technology Stack & Free-Tier Headroom

| Layer | Tool / Library | Purpose & Free-Tier Capacity |
| :--- | :--- | :--- |
| **Frontend & API** | Next.js 15 (App Router, TypeScript), Tailwind CSS, shadcn/ui | Full-stack React UI + Server Actions/Route Handlers; Vercel Hobby provides 100 GB bandwidth/mo. |
| **Database & Auth** | Supabase (PostgreSQL 15 + Google OAuth) | 500 MB DB (~250,000+ claim rows), 50,000 MAUs; strict RLS prevents client-side privilege escalation. |
| **Excel Parsing & Export** | `exceljs` (server-side export) + `xlsx` / `papaparse` (client import preview) | `exceljs` supports exact cell merges (`A1:M1`, `F2:K2`), yellow fill `#FFFF00`, Calibri 15pt/12pt fonts, and borders. |
| **PDF & QR Generation** | `@react-pdf/renderer` + `qrcode` | Generates printable Pre-Approval Summary, Digital Yellow Form Cover Sheet, Gate Pass, and Student Copy PDF. |
| **Email Alerts** | Resend (free: 3,000 emails/mo) or Gmail SMTP | Sends L1/L2 approval alerts, 24h/48h deadline reminders, and `ENTERED_IN_KP` notices. |
| **Validation** | `zod` + `react-hook-form` | Shared client/server schemas enforcing 7-digit Reg Nos, `0–100` percentages, and valid period arrays. |

---

## 3. Anti-Forgery Security Architecture (No Signature Images)
1. **Strict University Domain Lock:** Google OAuth callback validates `user.email.endsWith('@christuniversity.in')`. Non-university accounts are rejected before session creation.
2. **Server-Side Allowlist Authorization:** Approval mutations never trust client-sent roles. PostgreSQL RLS and Next.js Server Actions verify `auth.email()` against `club_faculty_map` (for L1/Post) or `users_roles` (`role = 'ASSOCIATE_HOD'`) for L2.
3. **Cryptographic Roster Snapshot (SHA-256):** When L2 Pre-Approval is executed, a PostgreSQL function serializes the canonical sorted roster (`reg_no|claim_date|periods` joined deterministically) and computes `encode(digest(payload, 'sha256'), 'hex')` via `pgcrypto`, storing it permanently in `pre_approval_hash`.
4. **Tamper-Proof Public QR Verification:** Every generated PDF encodes `https://<domain>/verify/<batch_code>`. Scanning it invokes a read-only Server Component that queries PostgreSQL live and displays official status, approver names/emails/IST timestamps, `IPM Application No.`, and the searchable approved roster.
5. **Immutable Audit Trail:** `approval_audit_logs` has `INSERT`-only RLS permissions (no `UPDATE` or `DELETE` for any application role). Every click logs `actor_email`, `action`, `roster_hash`, and `created_at` (server `now()`).

---

## 4. Exact 13-Column ExcelJS Export Specification
When the DoC Office clicks **Export KP Excel**, `/api/batches/[id]/export-xlsx` executes server-side using `exceljs`:
* **Worksheet Name:** `Excel Format`
* **Row 1 (Merged `A1:M1`):** Value = `<EVENT_NAME> — APPLICATION NO. <IPM_APP_NO> (BATCH: <BATCH_CODE>)` | Font: `Calibri`, `15pt`, Bold | Fill: Solid Yellow `#FFFF00` | Alignment: Center.
* **Row 2 (Headers):** Font: `Calibri`, `12pt`, Bold | Thin black borders:
  * `A2`: `Sl No`
  * `B2`: `Reg No`
  * `C2`: `Student name`
  * `D2`: `Class Name`
  * `E2`: `Date`
  * `F2:K2` (Merged): `Write Absent Hours in the Boxes below (Eg:Period9_45AM,Period10_45AM,Period11_45AM,Period7AM,Period8AM,Period9AM etc..)`
  * `L2`: `Current Percentage (without Claims)`
  * `M2`: `Attendance with Claims`
* **Rows `3..N` (Flattened 1 row per verified student-day, sorted by `claim_date ASC, class_name ASC, reg_no ASC`):**
  * `A`: Auto-increment `1..N`
  * `B`: 7-digit string (e.g., `2411205`)
  * `C`: Trimmed Title Case name
  * `D`: Standardized DoC class code (e.g., `4BCOMAFA`)
  * `E`: Text string strictly formatted `DD.MM.YYYY` (e.g., `14.11.2026`) — stored as explicit Excel text so Excel never auto-converts to `MM/DD`
  * `F..K`: Up to 6 selected period codes placed left-to-right from the canonical set:
    * Morning shift: `Period7AM`, `Period8AM`, `Period9AM`, `Period10AM`, `Period11AM`, `Period12PM`
    * Regular shift: `Period9_45AM`, `Period10_45AM`, `Period11_45AM`, `Period12_45PM`, `Period1_45PM`, `Period2_45PM`, `Period3_45PM`
  * `L`: Numeric `0.00` (soft red fill `#FEE2E2` if `< 75.0`)
  * `M`: Numeric `0.00`
* **Row `N+2` (Merged `A:M`):** Official footer note: `Note: a) Other formats will not be accepted at the submissions offices   b) The claim entry status must be verified before publishing the mid-sem and end-sem hall tickets.`
* **Row `N+3` (Merged `A:M`):** Digital Verification Strip: `Digitally Approved via DoC Claims Portal | L1: <email> (<IST>) | L2: <email> (<IST>) | Post: <email> (<IST>) | Verify: <URL>`

---

## 5. Non-Functional Requirements
* **Performance:** Bulk import of 300 student-day rows validates in `< 500ms`; `.xlsx` export generates in `< 1.5s`.
* **Timezone Integrity:** All deadlines (3-day post-event timer) and timestamps strictly normalize to **`Asia/Kolkata` (IST)**.
* **Data Privacy:** Public QR verification masks student Attendance % (shows only `Reg No`, `Name`, `Class`, `Dates`, `Periods`, and `Approval Status`) so personal attendance percentages remain private to faculty and office staff.