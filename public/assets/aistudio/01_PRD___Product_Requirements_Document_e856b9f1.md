# 01 — Product Requirements Document (PRD)

**Project Name:** DoC Yellow Form & Co-Curricular Claims Portal  
**Organization:** DoC Analytica Club, Department of Commerce (Central Campus), CHRIST (Deemed to be University), Bangalore  
**Version:** 1.0  

---

## 1. Executive Summary & Problem Statement
Organizing teams and volunteers across Department of Commerce (DoC) clubs currently spend **3–4 days** navigating a fragmented paper-and-printout loop:
1. Filling the physical **DoC Attendance Pre-Approval Form** (or printing an Excel sheet when exceeding 10 students).
2. Physically chasing a **Club Faculty Coordinator** (any 1 of up to 3 per club) and the **Associate HoD** (Dr. Anusha Srinivasan Iyer) for ink signatures before leaving class.
3. Picking up a pre-printed physical **Yellow Form** from the office, tracking multi-day event attendance manually, chasing post-event sign-off from the Faculty Coordinator, and handing printed sheets back to the DoC office for manual **KnowledgePro (KP)** entry.

The **DoC Claims Portal** digitizes this entire lifecycle into a unified, tamper-proof web platform that:
* Replaces physical Pre-Approval Forms and printed Excel annexures with identity-bound digital approvals via `@christuniversity.in` Google SSO.
* Preserves the **Hybrid IPM Handoff** by binding the pre-printed physical Yellow Form `Application No.` (e.g., `2604792`) to the verified digital batch.
* Outputs an error-free, **13-column (`A`–`M`) KP-ready Excel workbook** matching the exact office template plus a **Digital Verification PDF & QR Gate Pass**.

---

## 2. Scope & Boundaries
* **In Scope (V1):** DoC club organizing teams and volunteers (multi-day bulk rosters), 2-stage pre-approval, post-event attendance verification, hybrid IPM `Application No.` linking, 13-column Excel export, PDF/QR Gate Pass, and Digital Student Copy.
* **Out of Scope (V1):** Direct KnowledgePro (KP) API integration (handled via clean `.xlsx` export to DoC Office Admin), external/inter-collegiate fests, and Blue/Pink/White forms.

---

## 3. Target Users & Role-Based Access Control (RBAC)

| Role | Who Holds It | Core Permissions |
| :--- | :--- | :--- |
| **`STUDENT`** | Any DoC volunteer/OC member (`@christuniversity.in`) | Self-submit own attendance details via club event link; track personal claim status; download Digital Student Copy receipt. |
| **`CLUB_LEAD`** | Authorized club leads/secretaries (mapped per club) | Create event batches, generate volunteer self-entry links, bulk-upload CSV/Excel rosters, mark daily actual attendance, link physical IPM `Application No.`, submit Pre-Approval & Post-Event claims. |
| **`FACULTY_COORDINATOR`** | 1–3 faculty members mapped per club | Review, approve, request edits, or reject **Stage 1 (L1 Pre-Approval)** and **Stage 2 (Post-Event Verification)** for their assigned club(s) only. |
| **`ASSOCIATE_HOD`** | Dr. Anusha Srinivasan Iyer (plus HoD backup) | Review and approve/reject **Stage 1 (L2 Pre-Approval)** across all DoC clubs; grant 3-day late-submission overrides; approve post-event roster additions. |
| **`DOC_OFFICE_ADMIN`** | DoC Office clerk / claims coordinator | View `READY_FOR_OFFICE` queue directly from server; download locked 13-column Excel & Audit PDF; mark batches `ENTERED_IN_KP` (issuing Digital Student Copies); manage club-faculty mappings & semester cutoffs. |

---

## 4. Roster Intake Strategy: Dual-Mode Data Entry
* **Mode A — Volunteer Self-Entry Link (Recommended for >10 volunteers):** When a Club Lead creates an event draft (setting event dates, activity category, and default shifts), the portal generates a unique, time-bound invite link (`/join/[inviteToken]`). Volunteers log in with `@christuniversity.in` and fill only *their own* 5 fields: `Reg No`, `Class Name` (standardized dropdown), `Attendance % (without claims)`, `Attendance % (with claims)`, and checkboxes for their missed dates/periods. Rows stream live into the Club Lead's review table.
* **Mode B — Quick Grid / Bulk Excel Import (Fast for ≤10 or pre-collected lists):** Club Leads can add rows directly in an inline table or upload a CSV/XLSX roster. The portal auto-validates every row (7-digit Reg No, valid class code, date within event range, valid period slots) and flags errors before submission.

---

## 5. Functional Requirements

### 5.1 Stage 1: Attendance Pre-Approval
* Capture all mandatory fields from the physical DoC Pre-Approval Form and Yellow Form: `Purpose`, `Additional Explanation`, `Event Name`, `Activity Category` (`Co-Curricular` / `Extra Curricular` / `Departmental Activities`), `Start Date`, `End Date`, `Club`, and per-student-per-day `Exemption Timing` (selected periods), `Attendance % (without claims)`, and `Attendance % (with claims)`.
* **Soft-Flag `< 75%` Guardrail:** Any student with `Attendance % (without claims) < 75.0%` is automatically tagged with an amber/red **`<75% PHYSICAL`** warning pill. Submission is **not hard-blocked**; instead, the approval summary banner surfaces the exact count of flagged students so the Faculty Coordinator and Associate HoD can explicitly approve, keep, or remove individual flagged students before signing off.
* **First-to-Approve L1 Routing:** Submitting a draft notifies all 1–3 mapped Faculty Coordinators for that club. The **first** coordinator to approve locks L1 and advances the batch to the Associate HoD queue.
* **Instant Digital Gate Pass:** Once the Associate HoD clicks **Grant Pre-Approval**, the server snapshots the roster with a SHA-256 hash and unlocks a **Live QR Gate Pass** so volunteers can immediately leave class and show subject teachers verified proof.

### 5.2 Stage 2: Event Execution, Hybrid IPM Handoff & Post-Event Verification
* **Daily Attendance Marking:** During multi-day events, the Club Lead toggles daily `Attended` / `Absent` status per volunteer-day inside the portal.
* **Strict 3-Day Post-Event Deadline:** Starting at `23:59 IST` on the event's `End Date`, a live **72-hour (3-day) countdown** runs. Automated reminders fire at 24h and 48h. At Day 3 (`+72h`), submission auto-locks into `EXPIRED_LOCKED` unless the Associate HoD triggers a logged `LATE_OVERRIDE`.
* **Hybrid IPM Application No. Binding:** Before post-event submission, the Club Lead picks up 1 physical Yellow Form from the office and enters its pre-printed red 7-digit **`IPM Application No.`** (e.g., `2604792`) into the batch header. The system enforces uniqueness so no two batches reuse the same Application No.
* **Pre- vs. Post-Event Diff Enforcement:**
  * If final claimed rows are a **subset** of pre-approved rows (only removals/hour reductions), **Faculty Coordinator Post-Event Verification** completes approval and sends the batch straight to the DoC Office queue.
  * If the Club Lead attempts to **add a new Register Number, extra date, or extra period** not in the pre-approved snapshot, the batch is tagged `DELTA_FLAGGED` and requires **Associate HoD re-approval** on the added rows before reaching the office.

### 5.3 Stage 3: Direct-to-Office Export & Digital Student Copy
* **Direct Office Pull:** DoC Office Admin sees only `READY_FOR_OFFICE` batches, downloads the **13-column `.xlsx` file** (exact template match) and **Digital Verification PDF** directly from the portal—never via student email/USB.
* **Digital Student Copy:** Once the DoC Office clerk enters the batch into KP, clicking **Mark Entered in KP** stamps the `Received By` name and date, locks the batch as `ENTERED_IN_KP`, emails every approved student, and unlocks a downloadable **Digital Student Copy** mirroring the tear-off slip (`Application No.`, `Reg No(s)`, `Event Dates From–To`, `Date of Submission`, `Received By`, and verification QR).

---

## 6. Success Metrics (Pilot KPIs)
* **Turnaround Time:** Reduce pre-approval + post-event processing from **3–4 days** to **< 12 hours**.
* **Data Error Rate:** Reduce invalid 6/8-digit Reg Nos, flipped Excel dates, and mismatched class names to **0%**.
* **Zero Unauthorized Additions:** 100% detection of post-pre-approval roster edits.