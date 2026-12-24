# 05 — App Flow Logic & State Machine

**Project Name:** DoC Yellow Form & Co-Curricular Claims Portal  

---

## 1. Complete Batch State Machine
```text
[DRAFT] ──(Club Lead submits)──▶ [PENDING_L1_PRE]
                                    │   │
             (FC requests edit) ◀───┘   └───▶ (Any 1 of 3 FCs approves)
                     │                                 │
                     ▼                                 ▼
         [CHANGES_REQUESTED_PRE]               [PENDING_L2_PRE]
                     │                             │   │   │
      (Re-submit) ───┘      (AHoD rejects) ◀───────┘   │   └───▶ (AHoD requests edit)
                                   │                   │                 │
                                   ▼                   ▼                 ▼
                              [REJECTED]         [PRE_APPROVED]   [CHANGES_REQUESTED_PRE]
                                                       │
                    ┌──────────────────────────────────┼───────────────────────┐
                    │ (3-day timer expires             │ (Club marks actual    │
                    │  without submission)             │  attendance + enters  │
                    ▼                                  │  7-digit IPM App No.) │
             [EXPIRED_LOCKED]                          ▼                       │
                    │                          [PENDING_L1_POST]               │
       (AHoD grants │                            │           │                 │
        override) ──┴────────────────────────────┘           │                 │
                                                             │                 │
                 ┌───────────(No new students/hours added)───┴──(New student/extra hour added)──┐
                 ▼                                                                              ▼
        [READY_FOR_OFFICE] ◀───────────────(AHoD approves delta additions)────────── [PENDING_L2_DELTA]
                 │
    (DoC Office exports Excel/PDF
     & clicks 'Mark Entered in KP')
                 │
                 ▼
          [ENTERED_IN_KP] ──▶ Issues Digital Student Copy + Student Email
```

---

## 2. Critical Edge-Case & Concurrency Logic

### 2.1 First-to-Approve Race Condition (Up to 3 Faculty Coordinators)
If Faculty A and Faculty B open the L1 approval email at the exact same time, the RPC executes an atomic conditional update:
```sql
UPDATE claim_batches
SET status = 'PENDING_L2_PRE', l1_pre_approved_by = v_email, l1_pre_approved_at = now()
WHERE id = p_batch_id AND status = 'PENDING_L1_PRE'
RETURNING id;
```
Faculty A succeeds (`1 row returned`) and triggers the email to Dr. Anusha Srinivasan Iyer. Faculty B gets `0 rows` and sees a clean toast: *"Already approved by Prof. [Faculty A] just now."*

### 2.2 Post-Event Diff Detection (Preventing Silent Additions)
* On `L2_PRE_APPROVE`, all approved rows get `in_pre_approval_snapshot = TRUE` and `entry_status = 'PRE_APPROVED'`, and `pre_approval_hash` is sealed.
* During post-event finalization:
  * **Removal (No-show):** Club Lead marks a pre-approved row `REMOVED_POST_EVENT`. Allowed; moves to `PENDING_L1_POST` with a visual diff badge (`-3 removed`).
  * **Hour Reduction:** Student worked 3 periods instead of 6. Allowed; logged as a reduction, stays within `PENDING_L1_POST`.
  * **Addition (New Reg No, new Date, or extra Period):** System marks the row `ADDED_POST_EVENT`. After the Faculty Coordinator verifies `PENDING_L1_POST`, the state machine automatically detects `EXISTS (entry_status = 'ADDED_POST_EVENT')` and routes the batch to `PENDING_L2_DELTA` so the Associate HoD sees *only* the newly added rows highlighted in purple before releasing it to the DoC Office.

### 2.3 3-Day Post-Event Deadline Enforcement
* `post_deadline_at` is computed automatically in PostgreSQL as `event_end_date + 3 days at 23:59:59 IST`.
* A daily Vercel Cron job (runs at `00:05 IST`) checks batches in `PRE_APPROVED` where `now() > post_deadline_at AND late_override_granted = FALSE`, flipping them to `EXPIRED_LOCKED`.
* Automated reminders fire to the Club Lead at **24 hours** and **48 hours** post-event.
* If a genuine emergency delays submission, the Club Lead clicks **Request Late Override** (entering a reason), which notifies the Associate HoD; her 1-click approval sets `late_override_granted = TRUE` and reopens submission for 24 hours with full audit logging.

### 2.4 Cross-Club Duplicate Collision Check
When validating a roster (on draft save and before L1 submit), the server queries `claim_entries` across *other* active batches (`status NOT IN ('REJECTED', 'DRAFT')`) matching `(reg_no, claim_date)` with overlapping `periods` (`periods && existing.periods`). Any overlap displays an inline warning chip (`Overlap with DOCMUN 6.0 — Period9_45AM`).

### 2.5 Hybrid IPM Application No. Verification
* Entering the 7-digit `ipm_application_no` is **optional during Stage 1 Pre-Approval** and **mandatory before Stage 2 Post-Event submission**.
* Unique index enforces that one physical Yellow Form `Application No.` can never be attached to two different batches.

---

## 3. Server Action / API Route Contract

| Endpoint / Action | Allowed Role(s) | Core Logic |
| :--- | :--- | :--- |
| `POST /api/batches` | `CLUB_LEAD` | Creates `DRAFT` batch + generates `invite_token`. |
| `POST /api/join/[token]` | `STUDENT` (`@christuniversity.in`) | Validates event dates, 7-digit Reg No, `with >= without`, inserts/updates student's own rows while `invite_open = TRUE`. |
| `POST /api/batches/[id]/import` | `CLUB_LEAD` | Parses uploaded CSV/XLSX, normalizes dates (`DD.MM.YYYY`), validates class codes & period tokens, returns row-level error report. |
| `POST /api/batches/[id]/transition` | Role-checked per target state | Executes atomic state transition (`SUBMIT_PRE`, `L1_PRE_APPROVE`, `L2_PRE_APPROVE`, `SUBMIT_POST`, `L1_POST_VERIFY`, `L2_DELTA_APPROVE`, `REQUEST_CHANGES`, `REJECT`, `LATE_OVERRIDE`, `MARK_KP_ENTERED`) + writes `approval_audit_logs` + triggers email. |
| `GET /api/batches/[id]/export-xlsx` | `DOC_OFFICE_ADMIN`, `ASSOCIATE_HOD` | Streams exact 13-column (`A`–`M`) `#FFFF00`-banner `.xlsx` workbook for `READY_FOR_OFFICE` / `ENTERED_IN_KP` batches. |
| `GET /api/batches/[id]/export-pdf` | Authenticated participants / Office | Renders **Pre-Approval Gate Pass**, **Office Cover Sheet**, or **Digital Student Copy** PDF with live QR code. |
| `GET /verify/[batchCode]` | Public (Read-Only) | Displays live verification seal, approver emails/IST timestamps, `IPM Application No.`, and masked roster (no Attendance %). |