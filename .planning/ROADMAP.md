# Social-Hub: Roadmap (Milestone 4 - V4)

## Milestone 4: Admin Panel, Approval & Date-Range Access Gate, Instagram Tester Onboarding

```mermaid
flowchart TD
    M3["Milestone 3 (v3.0): Scheduler & UI/UX"] --> P15["Phase 15: Schema, RLS & Access Functions"]
    P15 --> P16["Phase 16: Fail-Closed Auth Gate, Date Restrictions & /account-status"]
    P16 --> P17["Phase 17: IG Tester Submission, Guide Modal, Dashboard Banner & OAuth Fix"]
    P16 --> P18["Phase 18: /admin Workspace, Audit Log & Security Verification"]
    P17 --> P18
```

---

### Archive Reference
- [x] **Milestone 1 (v1.0)**: Shipped `2026-11-29`. See [.planning/milestones/v1.0-ROADMAP.md](milestones/v1.0-ROADMAP.md)
- [x] **Milestone 2 (v2.0)**: Shipped `2026-11-30`. See [.planning/milestones/v2.0-ROADMAP.md](milestones/v2.0-ROADMAP.md)
- [x] **Milestone 3 (v3.0)**: Shipped `2026-12-01`. See [.planning/milestones/v3.0-ROADMAP.md](milestones/v3.0-ROADMAP.md)

---

### [x] Phase 15: Database Schema, Access Control Functions & Migration
- [x] Create Supabase migration extending `public.profiles` (`role`, `approval_status`, `email_confirmed_at`, `access_starts_at`, `access_expires_at`, `restriction_reason`, `approved_by`, `approved_at`), `public.instagram_tester_requests`, and `public.admin_audit_logs`.
- [x] Maintain strict column-level `REVOKE UPDATE` on admin/approval columns; allow `authenticated` `SELECT` on own access/status fields.
- [x] Update `handle_new_user()` trigger to sync `email_confirmed_at` and backfill pre-existing confirmed users as `approved` (including optional `ADMIN_EMAILS` promotion SQL step).
- [x] Add `public.is_user_access_allowed(uuid)` and wire it into RLS policies (`social_accounts`, `video_drafts`, `publish_tasks`, `instagram_tester_requests`, `storage.objects`) and Instagram cron claim RPCs (`claim_due_instagram_*`).
- [x] Sync `docs/database/full_production_schema.sql` and `.env.example` (`ADMIN_EMAILS`), and verify DB schema parity.

### [x] Phase 16: Fail-Closed Auth Gate, Date Restrictions & `/account-status`
- [x] Build `src/lib/security/access-control.ts` (`getUserAccessState`, `requireApprovedUser`, `requireAdminUser`) + strict `ADMIN_EMAILS` + DB `role` check.
- [x] Update `src/middleware.ts` to validate user approval & UTC date window on protected/admin routes (failing closed to `/account-status` when unconfirmed, pending, rejected, suspended, or outside `[access_starts_at, access_expires_at]`).
- [x] Update `src/app/actions/auth.ts` (`signIn`, `signInWithGoogle`) and `src/app/auth/callback/route.ts` to route non-approved/restricted users directly to `/account-status`.
- [x] Enforce `requireApprovedUser()` in all workspace Server Actions and user-facing `/api/**` routes.
- [x] Build `/account-status` UI displaying clear human-readable status, local formatted start/expiry timestamps (`<LocalTime />`), restriction reason (if any), and Sign Out.

### [x] Phase 17: Instagram Tester Submission Queue, Guide Modal, Dashboard Banner & OAuth Fix
- [x] Build zero-SSRF Instagram username / URL parser & validator (`src/lib/meta/instagram-handle.ts`) + Server Actions (`src/app/actions/instagram-requests.ts`).
- [x] Upgrade reusable `InstagramTesterGuideModal` with both Creator/Business account switching and step-by-step **Accept Tester Invite** instructions + `instagram.com/accounts/manage_access/` link.
- [x] Add **Submit Instagram Account** section + live request status cards on `/channels` triggering the guide modal upon submission.
- [x] Add persistent `/dashboard` action notification banner for `pending_admin` / `invite_sent` requests with a **"How to Accept Request"** button opening `InstagramTesterGuideModal`.
- [x] Auto-transition matching `instagram_tester_requests` to `connected` inside `src/app/api/auth/instagram/callback/route.ts`.
- [x] Patch `getInstagramAuthUrl()` in `src/lib/meta/oauth.ts` to pass `override_default_response_type=true` when `INSTAGRAM_CONFIG_ID` is configured.

### [x] Phase 18: Admin Panel (`/admin`), Audit Log & Security Verification
- [x] Conditionally expose **Admin** item in `AppShell` navigation (`src/components/layout/app-shell.tsx`) only for verified admins.
- [x] Build `/admin` Server Actions (`src/app/actions/admin.ts`) with `requireAdminUser`, `zod` validation, `checkRateLimit`, anti-self-lockout protection, and `admin_audit_logs` recording.
- [x] Build `/admin` dashboard UI:
  - **Users & Approvals Tab** (verified-email signup queue, Approve, Suspend/Reject with reason, Fixed-date & Custom Date-Range access picker).
  - **Instagram Tester Queue Tab** (submitted `@username` + sanitized profile link, 1-click Copy `@username`, Open Meta Roles link, Mark Invite Sent, Reject).
  - **Audit Log Tab** (admin activity timeline).
- [x] Execute security audit checks (RLS bypass attempts, privilege-escalation negative tests, route/API authorization sweep, `npx tsc --noEmit`) and update `docs/` (`DATABASE.md`, `SECURITY.md`, `FEATURES.md`, `ARCHITECTURE.md`, `USER_FLOWS.md`).
