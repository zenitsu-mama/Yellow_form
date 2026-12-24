# 04 — Backend Schema (Supabase / PostgreSQL)

**Project Name:** DoC Yellow Form & Co-Curricular Claims Portal  
**Database:** PostgreSQL 15 (Supabase)  

---

## 1. Entity-Relationship Summary
* `clubs` (1) ──< `club_faculty_map` (1–3 active coordinators per club)
* `clubs` (1) ──< `claim_batches` (1 batch = 1 event claim lifecycle)
* `claim_batches` (1) ──< `claim_entries` (1 row = 1 student on 1 event date with up to 6 period codes)
* `claim_batches` (1) ──< `approval_audit_logs` (append-only immutable trail of all approvals, overrides, and exports)
* `users_roles` (canonical allowlist mapping `@christuniversity.in` emails to privileged roles)

---

## 2. Production SQL DDL (`supabase/migrations/001_init.sql`)
```sql
-- Enable extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Enums
CREATE TYPE user_role AS ENUM (
  'STUDENT', 'CLUB_LEAD', 'FACULTY_COORDINATOR', 'ASSOCIATE_HOD', 'DOC_OFFICE_ADMIN'
);

CREATE TYPE activity_category AS ENUM (
  'CO_CURRICULAR', 'EXTRA_CURRICULAR', 'DEPARTMENTAL_ACTIVITIES'
);

CREATE TYPE batch_status AS ENUM (
  'DRAFT',
  'PENDING_L1_PRE',
  'CHANGES_REQUESTED_PRE',
  'PENDING_L2_PRE',
  'PRE_APPROVED',
  'PENDING_L1_POST',
  'PENDING_L2_DELTA',
  'CHANGES_REQUESTED_POST',
  'EXPIRED_LOCKED',
  'READY_FOR_OFFICE',
  'ENTERED_IN_KP',
  'REJECTED'
);

CREATE TYPE entry_state AS ENUM (
  'PRE_SUBMITTED',
  'PRE_APPROVED',
  'REMOVED_BY_APPROVER',
  'REMOVED_POST_EVENT',
  'ADDED_POST_EVENT',
  'VERIFIED_FINAL'
);

-- 1. Clubs Directory
CREATE TABLE clubs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,                -- e.g., 'DOC_ANALYTICA', 'DOCMUNSOC'
  name TEXT NOT NULL,                       -- e.g., 'DoC Analytica'
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Privileged Users Allowlist (Strictly @christuniversity.in)
CREATE TABLE users_roles (
  email TEXT PRIMARY KEY CHECK (email ~* '^[A-Za-z0-9._%+-]+@christuniversity\.in$'),
  full_name TEXT NOT NULL,
  role user_role NOT NULL,
  club_id UUID REFERENCES clubs(id),        -- Required for CLUB_LEAD; NULL for ASSOCIATE_HOD / DOC_OFFICE_ADMIN
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Club Faculty Coordinators Mapping (Max 3 active per club)
CREATE TABLE club_faculty_map (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  faculty_email TEXT NOT NULL REFERENCES users_roles(email) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (club_id, faculty_email)
);

-- 4. Master Claim Batches (1 per Event / Claim Submission)
CREATE TABLE claim_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_code TEXT UNIQUE NOT NULL,          -- e.g., 'DOC-2026-0042'
  ipm_application_no TEXT UNIQUE CHECK (ipm_application_no IS NULL OR ipm_application_no ~ '^[0-9]{7}$'),
  club_id UUID NOT NULL REFERENCES clubs(id),
  event_name TEXT NOT NULL,
  activity_type activity_category NOT NULL DEFAULT 'DEPARTMENTAL_ACTIVITIES',
  purpose TEXT NOT NULL,
  additional_details TEXT,                  -- Maps to "reverse side" explanation on Pre-Approval Form
  event_start_date DATE NOT NULL,
  event_end_date DATE NOT NULL CHECK (event_end_date >= event_start_date),
  post_deadline_at TIMESTAMPTZ GENERATED ALWAYS AS (
    ((event_end_date + INTERVAL '3 days')::timestamp + TIME '23:59:59') AT TIME ZONE 'Asia/Kolkata'
  ) STORED,
  late_override_granted BOOLEAN NOT NULL DEFAULT FALSE,
  late_override_by TEXT REFERENCES users_roles(email),
  late_override_reason TEXT,
  invite_token TEXT UNIQUE DEFAULT encode(gen_random_bytes(12), 'hex'),
  invite_open BOOLEAN NOT NULL DEFAULT FALSE,
  status batch_status NOT NULL DEFAULT 'DRAFT',
  submitted_by_email TEXT NOT NULL CHECK (submitted_by_email ~* '@christuniversity\.in$'),
  l1_pre_approved_by TEXT REFERENCES users_roles(email),
  l1_pre_approved_at TIMESTAMPTZ,
  l2_pre_approved_by TEXT REFERENCES users_roles(email),
  l2_pre_approved_at TIMESTAMPTZ,
  pre_approval_hash TEXT,                   -- SHA-256 cryptographic seal of pre-approved roster
  post_verified_by TEXT REFERENCES users_roles(email),
  post_verified_at TIMESTAMPTZ,
  final_approval_hash TEXT,                 -- SHA-256 seal of final verified roster
  kp_entered_by TEXT REFERENCES users_roles(email),
  kp_entered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Claim Entries (1 row = 1 student on 1 date — directly flattens to 13-col Excel)
CREATE TABLE claim_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID NOT NULL REFERENCES claim_batches(id) ON DELETE CASCADE,
  reg_no TEXT NOT NULL CHECK (reg_no ~ '^[0-9]{7}$'),
  student_name TEXT NOT NULL,
  student_email TEXT CHECK (student_email IS NULL OR student_email ~* '@christuniversity\.in$'),
  class_name TEXT NOT NULL,                 -- Standardized DoC code e.g. '4BCOMAFA'
  role_in_event TEXT DEFAULT 'Volunteer',   -- OC / Logistics / Volunteer / Participant
  claim_date DATE NOT NULL,
  periods TEXT[] NOT NULL CHECK (
    cardinality(periods) BETWEEN 1 AND 6
  ),                                        -- e.g. ARRAY['Period7AM','Period8AM','Period9AM']
  attendance_without_claims NUMERIC(5,2) NOT NULL CHECK (attendance_without_claims BETWEEN 0 AND 100),
  attendance_with_claims NUMERIC(5,2) NOT NULL CHECK (
    attendance_with_claims BETWEEN 0 AND 100 AND attendance_with_claims >= attendance_without_claims
  ),
  is_below_75_flag BOOLEAN GENERATED ALWAYS AS (attendance_without_claims < 75.00) STORED,
  entry_status entry_state NOT NULL DEFAULT 'PRE_SUBMITTED',
  in_pre_approval_snapshot BOOLEAN NOT NULL DEFAULT FALSE,
  exclusion_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (batch_id, reg_no, claim_date)     -- Blocks duplicate student-date rows in same batch
);

-- 6. Immutable Approval & Action Audit Log (INSERT-only)
CREATE TABLE approval_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  batch_id UUID NOT NULL REFERENCES claim_batches(id) ON DELETE CASCADE,
  actor_email TEXT NOT NULL,
  actor_role user_role NOT NULL,
  action TEXT NOT NULL,                     -- e.g., 'L1_PRE_APPROVE', 'L2_PRE_APPROVE', 'POST_VERIFY', 'LATE_OVERRIDE', 'EXPORT_XLSX', 'MARK_KP_ENTERED'
  from_status batch_status,
  to_status batch_status,
  comment TEXT,
  roster_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes for fast queues and cross-club collision checks
CREATE INDEX idx_batches_status_club ON claim_batches(status, club_id);
CREATE INDEX idx_entries_reg_date ON claim_entries(reg_no, claim_date);
CREATE INDEX idx_entries_batch_state ON claim_entries(batch_id, entry_status);
```

---

## 3. Database Integrity Triggers & Security Functions

### Trigger 1: Enforce Max 3 Active Faculty Coordinators per Club
```sql
CREATE OR REPLACE FUNCTION check_max_three_faculty() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.is_active AND (
    SELECT COUNT(*) FROM club_faculty_map
    WHERE club_id = NEW.club_id AND is_active = TRUE AND id <> COALESCE(NEW.id, gen_random_uuid())
  ) >= 3 THEN
    RAISE EXCEPTION 'A club can have a maximum of 3 active Faculty Coordinators.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_max_three_faculty
BEFORE INSERT OR UPDATE ON club_faculty_map
FOR EACH ROW EXECUTE FUNCTION check_max_three_faculty();
```

### Trigger 2: Deterministic SHA-256 Roster Hash Function
```sql
CREATE OR REPLACE FUNCTION compute_batch_roster_hash(p_batch_id UUID, p_stage TEXT)
RETURNS TEXT AS $$
DECLARE
  v_payload TEXT;
BEGIN
  SELECT string_agg(
    reg_no || '|' || to_char(claim_date, 'YYYY-MM-DD') || '|' || array_to_string(periods, ','),
    E'\n' ORDER BY claim_date ASC, reg_no ASC
  )
  INTO v_payload
  FROM claim_entries
  WHERE batch_id = p_batch_id
    AND (
      (p_stage = 'PRE' AND entry_status = 'PRE_APPROVED') OR
      (p_stage = 'FINAL' AND entry_status = 'VERIFIED_FINAL')
    );

  RETURN encode(digest(COALESCE(v_payload, 'EMPTY'), 'sha256'), 'hex');
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
```

---

## 4. Row-Level Security (RLS) Policies
* **`claim_batches`:**
  * `SELECT`: Visible to `DOC_OFFICE_ADMIN` and `ASSOCIATE_HOD` (all rows); `FACULTY_COORDINATOR` (rows matching their `club_faculty_map.club_id`); `CLUB_LEAD` (rows for their `club_id`); `STUDENT` (only batches containing their own `student_email` in `claim_entries`).
  * `UPDATE`: Blocked directly from browser client for status transitions. All state transitions execute via **Next.js Server Actions** + atomic PostgreSQL RPC functions (`SECURITY DEFINER`) that double-check `auth.email()` against `users_roles` and `club_faculty_map`.
* **`approval_audit_logs`:** `UPDATE` and `DELETE` are revoked for all roles (`REVOKE UPDATE, DELETE ON approval_audit_logs FROM PUBLIC, authenticated;`).