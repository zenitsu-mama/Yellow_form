# 03 — UI/UX Design Schema

**Project Name:** DoC Yellow Form & Co-Curricular Claims Portal  
**Design System:** Tailwind CSS + shadcn/ui  

---

## 1. Visual Design Tokens
* **Aesthetic:** Crisp institutional clarity inspired by Christ University branding—high scannability for busy faculty reviewing 50+ rows on mobile or desktop.
* **Color Palette:**
  * Primary Navy: `#0B2545` (headers, primary CTAs, sidebar)
  * Accent Yellow-Form Gold: `#EAB308` / Soft Cream `#FEF9C3` (subtle nod to physical Yellow Forms, active batch banners)
  * Status Semantic Colors:
    * `PRE_APPROVED` / `ENTERED_IN_KP`: Emerald `#059669` (`#ECFDF5` bg)
    * `< 75% Physical Flag` / `3-Day Urgent Warning`: Amber `#D97706` (`#FFFBEB` bg) / Red `#DC2626` (`#FEF2F2` bg)
    * `PENDING`: Blue `#2563EB` (`#EFF6FF` bg)
    * `DELTA_FLAGGED` (Post-event addition): Purple `#7C3AED` (`#F5F3FF` bg)
* **Typography:** `Inter` for UI/tables; `JetBrains Mono` for `Reg No`, `IPM Application No.`, `Batch ID`, and timestamps (eliminates `0/O` and `1/I` misreads).

---

## 2. Information Architecture & Sitemap
```text
/                         → Login (@christuniversity.in Google SSO) + Role Auto-Redirect
/dashboard                → Role-adaptive home (My Claims / Club Batches / Approval Queue / Office Queue)
/batches/new              → Club Lead: Create Event Batch + Dual-Mode Roster Intake
/batches/[id]             → Batch Workspace (Roster Table, Diff Viewer, Daily Attendance Toggle, IPM No. Link)
/join/[inviteToken]       → Volunteer Self-Entry Form (Mobile-first, 60-second submission)
/approvals                → Faculty Coordinator & Associate HoD: Fast-Review Queue
/approvals/[id]           → Decision View (Risk Banner, <75% Filter, Delta Diff, 1-Click Approve/Return)
/office                   → DoC Office Admin: Ready-for-KP Queue, 1-Click Excel/PDF Export, Mark Entered
/office/settings          → Manage Clubs, Faculty Coordinator Allowlists (max 3/club), Academic Cutoffs
/verify/[batchCode]       → Public Read-Only QR Verification Page (No login required for class teachers)
```

---

## 3. Key Screen Specifications

### Screen 1: Club Lead Batch Builder (`/batches/new` & `/batches/[id]`)
* **Top Header:** Event Name, Club Badge, Activity Category pills (`Co-Curricular` | `Extra Curricular` | `Departmental Activities`), Date Range picker, `Purpose` & optional `Brief Explanation` box.
* **Dual-Mode Action Bar:**
  * Primary button: **`Copy Volunteer Self-Entry Link`** (with live counter: *"34 volunteers self-submitted"* + toggle to close link).
  * Secondary buttons: **`Upload Excel/CSV`** | **`+ Add Row Manually`**.
* **Validation Strip:** Live counters showing `Total Students` | `Total Student-Days` | `Flagged <75%` (amber) | `Validation Errors` (red—blocks submit until fixed).
* **Interactive Roster Table:** Grouped by student (expandable by date) so a 4-day volunteer isn't typed 4 times. Period picker uses shift toggle (`7:00 AM Morning Shift` vs `9:45 AM Regular Shift`) with single-tap period chips (`Period7AM`, `Period8AM`, etc.).

### Screen 2: Volunteer Self-Entry Form (`/join/[inviteToken]`)
* Mobile-first single-card form locked to logged-in `@christuniversity.in` email.
* Pre-filled read-only banner: Club Name, Event Name, Allowed Dates.
* 5 Inputs: `Reg No` (7-digit numeric keyboard), `Student Name` (pre-filled from Google profile, editable), `Class Name` (searchable DoC dropdown, e.g., `4BCOMAFA`), `Attendance % Without Claims` & `With Claims` (instant helper note if `<75%` is entered: *"Note: Below 75% will be flagged for Faculty/Associate HoD review"*), and per-date period checkboxes.

### Screen 3: Faculty Coordinator & Associate HoD 30-Second Approval Screen (`/approvals/[id]`)
* **Sticky Top Decision Card (Mobile & Desktop):**
  * Batch summary: `DOCMUN 6.0` | `DOCMUNSOC` | `12–15 Nov 2026` | `48 Students (162 Student-Days)` | `Purpose`.
  * **Risk & Policy Summary Bar:**
    * Green pill if 0 flags: `All 48 students ≥ 75% physical attendance`
    * Amber pill if flagged: `3 students below 75% — [Filter Flagged]`
    * Purple pill (Post-Event only): `Diff vs Pre-Approved: 45 Verified | 3 Removed | 0 Added`
  * **Per-Row Action (Optional):** Approver can uncheck/exclude a single `<75%` student directly without rejecting the whole 50-student batch.
  * **Sticky Bottom/Header CTA:** **`Approve Batch`** (green, confirmation modal showing digital seal notice) | **`Request Edits`** (requires comment) | **`Reject`** (requires reason).

### Screen 4: Post-Event Verification & Hybrid IPM Link Drawer (`/batches/[id]`)
* Appears once status = `PRE_APPROVED`.
* **Live 3-Day Countdown Banner:** *"Post-event submission closes in `41h 18m` (Deadline: 18 Nov, 11:59 PM IST)"*.
* **Daily Attendance Checklist:** Quick toggle switches (`Present` / `No-Show`) per student-day; toggling `No-Show` strikes through the row in red.
* **Hybrid IPM Binding Box:** Required 7-digit input for **`Physical Yellow Form Application No.`** (e.g., `2604792`) with tooltip pointing to the red number at the top-right of the physical form.

### Screen 5: DoC Office Admin Queue (`/office`)
* Filter tabs: **`Ready for KP`** | **`Entered in KP`** | **`All Batches`**.
* Each row shows: `IPM App No.`, `Batch Code`, `Club & Event`, `Rows`, `Approvers Verified` (green ticks for L1, L2, Post), and three crisp actions:
  1. **`Download Excel (.xlsx)`** (13-column exact office format)
  2. **`Download Audit PDF`** (printable cover sheet + Digital Verification Block)
  3. **`Mark Entered in KP`** (captures clerk's logged-in name & date, transitions batch to `ENTERED_IN_KP`, emails students their Digital Student Copy).

### Screen 6: Public QR Gate Pass Verification (`/verify/[batchCode]`)
* Zero login friction for class teachers scanning a volunteer's phone/PDF.
* Displays verified banner (**`PRE-APPROVED — VALID FOR CLASS EXEMPTION`** or **`REVOKED / EXPIRED`**), `IPM App No.`, approver chain with exact IST timestamps, and a live search box (`Search Reg No...`) that highlights the student's approved dates and `Period7AM`/`Period9_45AM` slots (without exposing their Attendance %).