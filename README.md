# DoC Yellow Form & Co-Curricular Claims Portal

Pre-KP approval, validation, live QR verification, and exact 13-column Excel export portal for Department of Commerce clubs at **CHRIST (Deemed to be University), Bangalore Central Campus**.

## Included Modules (Stages 1–8)
- **Strict `@christuniversity.in` Auth & RBAC**: Server-verified sessions with role resolution (`STUDENT`, `CLUB_LEAD`, `FACULTY_COORDINATOR`, `ASSOCIATE_HOD`, `DOC_OFFICE_ADMIN`).
- **Department Settings (`/office/settings`)**: Club management, max-3 active Faculty Coordinator allowlist enforcement, role allowlist editor, transactional email alert log, and 3-day deadline lock sweep.
- **Dual-Mode Roster Intake (`/batches/new`, `/batches/:id`, `/join/:token`)**: Mobile-first volunteer self-entry links plus CSV/XLSX bulk import with row-level Zod validation and cross-club overlap collision warnings.
- **Two-Stage Pre-Approval Engine (`/approvals`, `/approvals/:id`)**: First-to-approve L1 locking, `<75%` physical attendance soft-flag banner, per-row exclusion, SHA-256 canonical roster snapshot sealing, and immutable audit trail.
- **Live QR Gate Pass & Public Verification (`/verify/:batchCode`)**: Zero-login read-only verification page and Gate Pass PDF with embedded QR codes. Student attendance percentages are intentionally masked publicly.
- **Post-Event Verification & Hybrid IPM Handoff**: 72-hour IST countdown, late override requests/approvals, unique 7-digit physical Yellow Form `IPM Application No.` binding, and automatic diff/delta routing (`PENDING_L2_DELTA` for added rows).
- **DoC Office Admin Queue & Exports (`/office`)**: Exact 13-column (`A`–`M`) `#FFFF00`-banner `exceljs` `.xlsx` exporter (`Excel Format` sheet), Office Audit Cover PDF, `Mark Entered in KP`, and Digital Student Copy PDF receipts.

## Deploying to Supabase (PostgreSQL)
Since Cloud SQL was skipped for this workspace preview, the live app persists state locally in `data/portal_store.json`. When deploying with Supabase:
1. Run `supabase/migrations/001_init.sql` in the Supabase SQL Editor.
2. Run `supabase/seed.sql` to populate initial clubs and role allowlists.
3. Configure environment variables documented in `.env.example` (`APP_URL`, `RESEND_API_KEY`, `EMAIL_FROM`, `CRON_SECRET`, `SUPABASE_*`).
4. Set up the daily Vercel Cron schedule included in `vercel.json` (`5 18 * * *` UTC = `00:05 IST`) pointing to `/api/cron/deadlines`.

## Local Scripts
- `npm run dev` — Starts Express API + Vite dev server on port 3000.
- `npm run build` — Builds the client bundle (`dist/`) and Express server (`server.js`).
- `npm run start` — Runs the production build (`node server.js`).
- `npm run lint` — Runs TypeScript checks (`tsc --noEmit`).
