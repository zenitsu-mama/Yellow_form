-- DoC Yellow Form & Co-Curricular Claims Portal
-- Production Supabase / PostgreSQL 15 Schema (04_Backend_Schema.md)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Enums
-- NOTE: STUDENT is retained only for legacy enum compatibility and is NOT a main portal login role.
-- Active portal roles: CLUB_LEAD, FACULTY_COORDINATOR, ASSOCIATE_HOD, DOC_OFFICE_ADMIN.
-- Volunteers submit team entries via /join/[inviteToken] using any verified @christuniversity.in email.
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
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Privileged Users Allowlist (Strictly @christuniversity.in)
CREATE TABLE users_roles (
  email TEXT PRIMARY KEY CHECK (email ~* '^[A-Za-z0-9._%+-]+@christuniversity\.in$'),
  full_name TEXT NOT NULL,
  role user_role NOT NULL,
  club_id UUID REFERENCES clubs(id),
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

-- 4. Master Claim Batches
CREATE TABLE claim_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_code TEXT UNIQUE NOT NULL,
  ipm_application_no TEXT UNIQUE CHECK (ipm_application_no IS NULL OR ipm_application_no ~ '^[0-9]{7}$'),
  club_id UUID NOT NULL REFERENCES clubs(id),
  event_name TEXT NOT NULL,
  activity_type activity_category NOT NULL DEFAULT 'DEPARTMENTAL_ACTIVITIES',
  purpose TEXT NOT NULL,
  additional_details TEXT,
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
  pre_approval_hash TEXT,
  post_verified_by TEXT REFERENCES users_roles(email),
  post_verified_at TIMESTAMPTZ,
  final_approval_hash TEXT,
  kp_entered_by TEXT REFERENCES users_roles(email),
  kp_entered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Claim Entries (1 row = 1 student on 1 date)
CREATE TABLE claim_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID NOT NULL REFERENCES claim_batches(id) ON DELETE CASCADE,
  reg_no TEXT NOT NULL CHECK (reg_no ~ '^[0-9]{7}$'),
  student_name TEXT NOT NULL,
  student_email TEXT CHECK (student_email IS NULL OR student_email ~* '@christuniversity\.in$'),
  class_name TEXT NOT NULL,
  role_in_event TEXT DEFAULT 'Volunteer',
  claim_date DATE NOT NULL,
  periods TEXT[] NOT NULL CHECK (cardinality(periods) BETWEEN 1 AND 6),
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
  UNIQUE (batch_id, reg_no, claim_date)
);

-- 6. Immutable Approval & Action Audit Log (INSERT-only)
CREATE TABLE approval_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  batch_id UUID NOT NULL REFERENCES claim_batches(id) ON DELETE CASCADE,
  actor_email TEXT NOT NULL,
  actor_role user_role NOT NULL,
  action TEXT NOT NULL,
  from_status batch_status,
  to_status batch_status,
  comment TEXT,
  roster_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_batches_status_club ON claim_batches(status, club_id);
CREATE INDEX idx_entries_reg_date ON claim_entries(reg_no, claim_date);
CREATE INDEX idx_entries_batch_state ON claim_entries(batch_id, entry_status);

-- Trigger 1: Max 3 active Faculty Coordinators per club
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

-- Trigger 2: Deterministic SHA-256 Roster Hash Function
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

-- Row-Level Security Hardening
ALTER TABLE clubs ENABLE ROW LEVEL SECURITY;
ALTER TABLE users_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE club_faculty_map ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE UPDATE, DELETE ON approval_audit_logs FROM PUBLIC, authenticated;

-- Public read of active clubs for dropdowns
CREATE POLICY clubs_read ON clubs FOR SELECT TO authenticated USING (TRUE);

-- Users can read their own role; HoD/Office can read all
CREATE POLICY users_roles_select ON users_roles FOR SELECT TO authenticated USING (
  email = auth.email()
  OR EXISTS (
    SELECT 1 FROM users_roles ur
    WHERE ur.email = auth.email() AND ur.is_active AND ur.role IN ('ASSOCIATE_HOD', 'DOC_OFFICE_ADMIN')
  )
);

CREATE POLICY club_faculty_read ON club_faculty_map FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY claim_batches_select ON claim_batches FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM users_roles ur
    WHERE ur.email = auth.email() AND ur.is_active AND ur.role IN ('ASSOCIATE_HOD', 'DOC_OFFICE_ADMIN')
  )
  OR EXISTS (
    SELECT 1 FROM club_faculty_map fm
    WHERE fm.club_id = claim_batches.club_id AND fm.faculty_email = auth.email() AND fm.is_active
  )
  OR EXISTS (
    SELECT 1 FROM users_roles ur
    WHERE ur.email = auth.email() AND ur.is_active AND ur.role = 'CLUB_LEAD' AND ur.club_id = claim_batches.club_id
  )
  OR EXISTS (
    SELECT 1 FROM claim_entries ce
    WHERE ce.batch_id = claim_batches.id AND ce.student_email = auth.email()
  )
);

CREATE POLICY claim_entries_select ON claim_entries FOR SELECT TO authenticated USING (
  student_email = auth.email()
  OR EXISTS (
    SELECT 1 FROM claim_batches cb WHERE cb.id = claim_entries.batch_id
  )
);

CREATE POLICY audit_logs_select ON approval_audit_logs FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM users_roles ur
    WHERE ur.email = auth.email() AND ur.is_active AND ur.role IN ('ASSOCIATE_HOD', 'DOC_OFFICE_ADMIN', 'FACULTY_COORDINATOR', 'CLUB_LEAD')
  )
);

CREATE POLICY audit_logs_insert ON approval_audit_logs FOR INSERT TO authenticated WITH CHECK (
  actor_email = auth.email()
);
