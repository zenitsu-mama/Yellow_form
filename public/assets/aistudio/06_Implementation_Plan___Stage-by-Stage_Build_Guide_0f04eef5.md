# 06 — Stage-by-Stage Implementation Plan

**Project Name:** DoC Yellow Form & Co-Curricular Claims Portal  
**Target Builder:** Google AI Studio (guided step-by-step)  
**Golden Rule for AI Studio:** Build **one stage at a time**. Do NOT move to the next stage until the current stage compiles cleanly, passes its verification checklist, and you explicitly reply `"Stage X verified — proceed to Stage X+1"`.

---

## Stage Overview & Execution Order

| Stage | Module Focus | Key Deliverable | Est. Effort |
| :--- | :--- | :--- | :--- |
| **Stage 1** | Foundation, Auth & Database | Next.js 15 setup, Supabase migration, `@christuniversity.in` Google SSO, RBAC middleware | Step 1 |
| **Stage 2** | Master Admin & Club Config | `/office/settings` to manage Clubs, max 3 Faculty Coordinators per club, and Associate HoD allowlist | Step 2 |
| **Stage 3** | Batch Creation & Dual-Mode Intake | `/batches/new`, `/batches/[id]`, `/join/[inviteToken]` self-entry form, CSV/XLSX bulk import & Zod validation | Step 3 |
| **Stage 4** | Stage 1 Pre-Approval Engine | First-to-approve L1 (3 FCs) → L2 (Associate HoD), `<75%` soft-flag banner, SHA-256 snapshot seal | Step 4 |
| **Stage 5** | Gate Pass & Public QR Verification | `/verify/[batchCode]` live read-only page + Pre-Approval Gate Pass PDF with QR code | Step 5 |
| **Stage 6** | Post-Event, 3-Day Timer & IPM Link | Daily attendance toggle, 72h countdown + late override, 7-digit IPM App No., diff/delta routing | Step 6 |
| **Stage 7** | DoC Office Export & Student Copy | Exact 13-column `#FFFF00` `exceljs` exporter, Audit PDF, `ENTERED_IN_KP` + Digital Student Copy | Step 7 |
| **Stage 8** | Emails, Cron & Final Hardening | Resend email alerts (L1/L2/24h/48h/KP), Vercel Cron auto-lock, end-to-end test pass | Step 8 |

---

## Stage 1: Foundation, Database Schema & `@christuniversity.in` Auth
**Objective:** Stand up the project skeleton, Supabase PostgreSQL schema, and strict university-domain Google OAuth login.

* **What to Build:**
  1. Next.js 15 (App Router, TypeScript) + Tailwind CSS + `shadcn/ui` base layout with Christ University Navy (`#0B2545`) & Yellow-Form Gold (`#EAB308`) theme tokens from `03_UI_UX_Design_Schema.md`.
  2. Complete SQL migration file `supabase/migrations/001_init.sql` from `04_Backend_Schema.md` (tables, enums, `check_max_three_faculty` trigger, `compute_batch_roster_hash` function, and RLS policies).
  3. Seed script `supabase/seed.sql` with sample DoC clubs (`DOC_ANALYTICA`, `DOCMUNSOC`, `CUCA`), 1 sample `ASSOCIATE_HOD`, 1 `DOC_OFFICE_ADMIN`, 3 `FACULTY_COORDINATOR`s for `DOC_ANALYTICA`, and 1 `CLUB_LEAD`.
  4. Supabase Auth Google OAuth callback that **rejects any email not ending in `@christuniversity.in`** and resolves user role from `users_roles` (defaulting to `STUDENT`).
  5. Protected `/dashboard` placeholder showing the logged-in user's email, name, and resolved role badge.
* **Prompt to Give AI Studio:**
  > *"Build **Stage 1 only** from `06_Implementation_Plan.md` using `02_TRD.md`, `03_UI_UX_Design_Schema.md`, and `04_Backend_Schema.md`. Generate the Next.js 15 base config, Tailwind theme, `supabase/migrations/001_init.sql`, `supabase/seed.sql`, Supabase client helpers, `@christuniversity.in` Google OAuth login page (`/`), auth callback with domain restriction, and a role-aware `/dashboard` shell. Do not build batch forms or approvals yet."*
* **Exit Criteria (Verify Before Moving On):**
  * Non-`@christuniversity.in` email is blocked cleanly with an error message.
  * `@christuniversity.in` email logs in and displays the correct role from `users_roles`.
  * `001_init.sql` runs in Supabase SQL Editor with zero syntax errors.

---

## Stage 2: Admin Settings & Club-Faculty Mapping
**Objective:** Give `DOC_OFFICE_ADMIN` and `ASSOCIATE_HOD` a UI to configure clubs and the 1–3 Faculty Coordinator allowlists so nothing is hardcoded.

* **What to Build:**
  1. `/office/settings` page restricted to `DOC_OFFICE_ADMIN` and `ASSOCIATE_HOD`.
  2. CRUD UI for `clubs` (Create/Toggle active clubs).
  3. Assignment panel for `club_faculty_map` displaying active count (`e.g., 2 / 3 Faculty Assigned`) and catching the database's max-3 trigger gracefully with a clear UI error.
  4. Panel to assign/revoke `CLUB_LEAD` and `DOC_OFFICE_ADMIN` emails in `users_roles`.
* **Prompt to Give AI Studio:**
  > *"Stage 1 is verified. Now build **Stage 2 only**: the `/office/settings` page and Server Actions for managing `clubs`, `users_roles`, and `club_faculty_map` (enforcing the max 3 active Faculty Coordinators per club rule from the database trigger)."*
* **Exit Criteria:**
  * Attempting to add a 4th active Faculty Coordinator to the same club shows a clean validation error.
  * `CLUB_LEAD` and `STUDENT` users cannot access `/office/settings`.

---

## Stage 3: Batch Creation & Dual-Mode Roster Intake
**Objective:** Let Club Leads create event batches and collect volunteer rosters cleanly via either **Self-Entry Link** or **Bulk CSV/Excel Import**.

* **What to Build:**
  1. Shared `zod` validation schemas (`src/lib/validation.ts`): 7-digit Reg No, standardized DoC class code list, `attendance_without_claims` (`0–100`), `attendance_with_claims >= without`, canonical period tokens (`Period7AM`–`Period12PM`, `Period9_45AM`–`Period3_45PM`, max 6 per row), `DD.MM.YYYY` date normalizer.
  2. `/batches/new` form (`CLUB_LEAD`): Event Name, Club, Activity Category, Date Range, `Purpose`, `Additional Details`. Creates `DRAFT` batch + `invite_token`.
  3. `/join/[inviteToken]` mobile-first Volunteer Self-Entry page (`STUDENT` / `@christuniversity.in`) with live `<75%` amber helper notice and per-date period chips.
  4. `/batches/[id]` Club Lead workspace with:
     * Copy Self-Entry Link button + Open/Close toggle.
     * Bulk CSV/XLSX upload (`papaparse` / `xlsx`) with row-level validation preview table showing exact errors before saving.
     * Inline `+ Add Row Manually` drawer.
     * Cross-club duplicate overlap check warning (`Overlap with <Event> — <Period>`).
     * Live Validation Strip (`Total Students | Total Student-Days | Flagged <75% | Validation Errors`).
* **Prompt to Give AI Studio:**
  > *"Stage 2 is verified. Now build **Stage 3 only**: shared Zod schemas (`src/lib/validation.ts`), `POST /api/batches`, `POST /api/join/[token]`, `POST /api/batches/[id]/import`, and the `/batches/new`, `/join/[inviteToken]`, and `/batches/[id]` pages matching `03_UI_UX_Design_Schema.md`. Include shift toggles for Morning (`Period7AM`–`Period12PM`) and Regular (`Period9_45AM`–`Period3_45PM`) periods."*
* **Exit Criteria:**
  * Broken 6/8-digit Reg No, inverted percentages (`with < without`), and flipped dates are blocked with inline errors.
  * `<75%` physical attendance displays an amber warning chip but still allows saving.
  * Volunteers can submit via `/join/[inviteToken]` on mobile and rows appear live inside `/batches/[id]`.

---

## Stage 4: Two-Stage Pre-Approval Engine (L1 → L2) & SHA-256 Seal
**Objective:** Implement the atomic, anti-forgery approval chain from Club Lead → any 1 of 3 Faculty Coordinators → Associate HoD.

* **What to Build:**
  1. Atomic PostgreSQL RPC / Server Action handler `/api/batches/[id]/transition` implementing `SUBMIT_PRE`, `L1_PRE_APPROVE`, `L2_PRE_APPROVE`, `REQUEST_CHANGES`, and `REJECT`.
  2. First-to-approve concurrency lock on `PENDING_L1_PRE` (`WHERE status = 'PENDING_L1_PRE'`).
  3. On `L2_PRE_APPROVE`: mark approved entries `in_pre_approval_snapshot = TRUE`, `entry_status = 'PRE_APPROVED'`, call `compute_batch_roster_hash(batch_id, 'PRE')`, store `pre_approval_hash`, and write immutable row to `approval_audit_logs`.
  4. `/approvals` queue (role-scoped) and `/approvals/[id]` 30-second decision screen with Sticky Top Card, `<75%` filter pill, per-row exclude checkbox, and approval confirmation modal.
* **Prompt to Give AI Studio:**
  > *"Stage 3 is verified. Now build **Stage 4 only**: the atomic transition endpoint `/api/batches/[id]/transition` (covering Pre-Approval states only), immutable `approval_audit_logs` inserts, SHA-256 snapshot sealing on `L2_PRE_APPROVE`, and the `/approvals` and `/approvals/[id]` screens from `03_UI_UX_Design_Schema.md` and `05_App_Flow_Logic.md`."*
* **Exit Criteria:**
  * Only mapped club faculty can approve L1; only `ASSOCIATE_HOD` can approve L2.
  * If Faculty A approves first, Faculty B receives a clean *"Already approved"* message.
  * `pre_approval_hash` is populated and immutable after `L2_PRE_APPROVE`.

---

## Stage 5: Live QR Gate Pass & Public Verification Page
**Objective:** Give pre-approved volunteers instant proof to show subject teachers to leave class—without relying on static, Photoshop-able images.

* **What to Build:**
  1. Public read-only `/verify/[batchCode]` page (no login required) displaying status badge, `IPM App No.` (if linked), L1/L2/Post approver names + `@christuniversity.in` emails + IST timestamps, and a live `Search Reg No...` box showing approved dates and periods (**masking Attendance %**).
  2. PDF generator route `/api/batches/[id]/export-pdf?type=gate_pass` using `@react-pdf/renderer` + `qrcode` embedding the live `/verify/[batchCode]` QR code and Digital Verification Block (no signature images).
* **Prompt to Give AI Studio:**
  > *"Stage 4 is verified. Now build **Stage 5 only**: the public read-only `/verify/[batchCode]` QR verification page (masking Attendance %) and the Pre-Approval Gate Pass PDF generator (`/api/batches/[id]/export-pdf?type=gate_pass`) using `@react-pdf/renderer` and `qrcode`."*
* **Exit Criteria:**
  * Scanning the generated PDF's QR code opens `/verify/[batchCode]` in an incognito browser and pulls live data from Supabase.
  * Attendance percentages are NOT visible anywhere on the public page.

---

## Stage 6: Post-Event Verification, 3-Day Countdown & Hybrid IPM Link
**Objective:** Handle actual event attendance marking, the 72-hour post-event deadline, physical Yellow Form `Application No.` binding, and automatic delta detection.

* **What to Build:**
  1. Post-event drawer inside `/batches/[id]` (active when status = `PRE_APPROVED` or `EXPIRED_LOCKED`):
     * Live **72-hour (3-day) countdown banner** referencing `post_deadline_at` (IST).
     * Daily `Present` / `No-Show` toggle per student-day (marks `REMOVED_POST_EVENT`).
     * Required **7-digit `IPM Application No.`** input (uniqueness-checked).
     * `Request Late Override` form if status = `EXPIRED_LOCKED` (routes to Associate HoD).
  2. Extend `/api/batches/[id]/transition` with `SUBMIT_POST`, `L1_POST_VERIFY`, `L2_DELTA_APPROVE`, and `LATE_OVERRIDE`.
  3. Automatic **Diff/Delta Routing**: removals/reductions go straight from `L1_POST_VERIFY` → `READY_FOR_OFFICE`; any added student/date/period (`ADDED_POST_EVENT`) automatically routes to `PENDING_L2_DELTA` for Associate HoD sign-off with purple highlight badges.
* **Prompt to Give AI Studio:**
  > *"Stage 5 is verified. Now build **Stage 6 only**: the Post-Event Verification drawer in `/batches/[id]`, live 3-day IST countdown, 7-digit unique `ipm_application_no` binding, Late Override workflow, and diff/delta routing (`PENDING_L1_POST` → `PENDING_L2_DELTA` or `READY_FOR_OFFICE`) in `/api/batches/[id]/transition`."*
* **Exit Criteria:**
  * Cannot submit post-event without a valid, unused 7-digit `IPM Application No.`.
  * Adding a new student post-event automatically flags the row purple and routes to `PENDING_L2_DELTA`.
  * Removing a no-show student passes straight from Faculty Coordinator verification to `READY_FOR_OFFICE`.

---

## Stage 7: DoC Office Admin Queue, 13-Col Excel Exporter & Student Copy
**Objective:** Eliminate manual re-typing by generating the exact 13-column `#FFFF00` `.xlsx` template directly from the server for the DoC Office clerk.

* **What to Build:**
  1. `/office` queue (`DOC_OFFICE_ADMIN` & `ASSOCIATE_HOD`) with tabs: `Ready for KP`, `Entered in KP`, `All Batches`.
  2. Server-side **`exceljs`** exporter `/api/batches/[id]/export-xlsx` implementing **Section 4 of `02_TRD.md`** pixel-for-pixel:
     * Sheet name `Excel Format`, merged yellow banner `A1:M1` (`#FFFF00`, Calibri 15pt Bold).
     * Exact 13 headers `A2:M2` with `F2:K2` merged and Column `M` = `Attendance with Claims`.
     * Explicit text dates formatted `DD.MM.YYYY`, left-to-right `Period*` codes, soft-red fill on `<75%` cells, footer note + Digital Verification Strip.
  3. Office Audit PDF (`?type=office_cover`) and Student Copy PDF (`?type=student_copy` mirroring the tear-off slip).
  4. `MARK_KP_ENTERED` action stamping `kp_entered_by`, `kp_entered_at`, transitioning batch to `ENTERED_IN_KP`, and unlocking Student Copy downloads on `/dashboard`.
* **Prompt to Give AI Studio:**
  > *"Stage 6 is verified. Now build **Stage 7 only**: the `/office` admin queue, the exact 13-column `exceljs` exporter (`/api/batches/[id]/export-xlsx`) following Section 4 of `02_TRD.md`, the `office_cover` and `student_copy` PDF templates, and the `MARK_KP_ENTERED` workflow."*
* **Exit Criteria:**
  * Downloaded `.xlsx` opens cleanly in Excel with yellow `A1:M1` banner, exact `DD.MM.YYYY` text dates, and zero corrupted Register Numbers.
  * Clicking `Mark Entered in KP` unlocks the Digital Student Copy for volunteers.

---

## Stage 8: Automated Emails, Cron Job & Final Hardening
**Objective:** Automate notifications and deadline locking, then run an end-to-end smoke test before piloting with DOC Analytica.

* **What to Build:**
  1. Email utility `src/lib/email.ts` (Resend API with console-log fallback when `RESEND_API_KEY` is unset) firing on:
     * `SUBMIT_PRE` → emails all 1–3 Faculty Coordinators.
     * `L1_PRE_APPROVE` → emails Associate HoD.
     * `L2_PRE_APPROVE` → emails Club Lead with Gate Pass QR link.
     * `MARK_KP_ENTERED` → emails approved volunteers with Digital Student Copy link.
  2. Vercel Cron route `/api/cron/deadlines` (`vercel.json` schedule `5 18 * * *` UTC = `00:05 IST`) to send 24h/48h reminders and flip overdue `PRE_APPROVED` batches to `EXPIRED_LOCKED`.
  3. End-to-end smoke test checklist across all 5 roles (`CLUB_LEAD`, `STUDENT`, `FACULTY_COORDINATOR`, `ASSOCIATE_HOD`, `DOC_OFFICE_ADMIN`).
* **Prompt to Give AI Studio:**
  > *"Stage 7 is verified. Now build **Stage 8**: `src/lib/email.ts` transactional alerts (with dev fallback), the `/api/cron/deadlines` Vercel Cron route + `vercel.json`, and a final README.md with deployment steps for Vercel + Supabase."*
* **Exit Criteria:**
  * All environment variables documented in `.env.example`.
  * `npm run build` succeeds with zero TypeScript or ESLint errors.