# Social-Hub: Requirements Matrix (Milestone 4 - V4)

**Milestone**: V4 - Admin Panel, Approval & Date-Range Access Gate, Instagram Tester Onboarding Queue  
**Status**: Active (Approved Decisions V4-A1 through V4-A5)

---

## 1. Database Schema, RLS & Security Hardening (ADMIN-DB)
- [x] **ADMIN-DB-01**: Extend `public.profiles` with `role` (`'user' | 'admin'`), `approval_status` (`'pending' | 'approved' | 'rejected' | 'suspended'`), `email_confirmed_at`, `access_starts_at`, `access_expires_at`, `restriction_reason`, `approved_by`, `approved_at`, plus `CHECK (access_starts_at IS NULL OR access_expires_at IS NULL OR access_expires_at > access_starts_at)`.
- [x] **ADMIN-DB-02**: Strictly exclude all admin/access columns from `GRANT UPDATE` to `authenticated`/`anon` (client `UPDATE` remains limited to `full_name`, `avatar_url`, `updated_at`), while granting `SELECT` on own access/status columns so `/account-status` and sidebar checks work cleanly.
- [x] **ADMIN-DB-03**: Update `public.handle_new_user()` trigger (`AFTER INSERT OR UPDATE ON auth.users`) to sync `email_confirmed_at` cleanly without overwriting an existing profile's `role` or `approval_status`, and backfill all pre-migration confirmed accounts as `approved`.
- [x] **ADMIN-DB-04**: Add `public.is_user_access_allowed(p_user_id UUID)` (`SECURITY DEFINER`, `SET search_path = public, pg_temp`) enforcing `approval_status = 'approved'`, `email_confirmed_at IS NOT NULL`, `access_starts_at`, and `access_expires_at`; attach it to RLS policies on `social_accounts`, `video_drafts`, `publish_tasks`, `instagram_tester_requests`, and `storage.objects` (`scheduled-videos`).
- [x] **ADMIN-DB-05**: Create `public.instagram_tester_requests` with normalized unique partial index (`UNIQUE (user_id, instagram_username) WHERE status IN ('pending_admin', 'invite_sent')`) and strict owner-scoped RLS (`is_user_access_allowed(auth.uid())`).
- [x] **ADMIN-DB-06**: Create `public.admin_audit_logs` (`REVOKE ALL` from `PUBLIC, anon, authenticated`; `service_role` access only) to log every approval, suspension, date-window change, and IG tester invite update.
- [x] **ADMIN-DB-07**: Update `claim_due_instagram_initiate_tasks` and `claim_due_instagram_publish_tasks` to `INNER JOIN public.profiles` and filter `public.is_user_access_allowed(pt.user_id) = TRUE` so expired/suspended users' scheduled background jobs pause cleanly until extended/re-approved.
- [x] **ADMIN-DB-08**: Keep `docs/database/full_production_schema.sql` 100% synced with live Supabase schema parity.

## 2. Fail-Closed Auth, Approval & Date-Range Access Gate (GATE)
- [x] **GATE-01**: Create shared server authorization module (`src/lib/security/access-control.ts`) exporting `getUserAccessState`, `requireApprovedUser`, and `requireAdminUser` (checking DB `role = 'admin'` OR server-only `ADMIN_EMAILS` allowlist while requiring approved/confirmed status unless explicitly bootstrapped).
- [x] **GATE-02**: Enforce access state in Edge/Middleware (`src/middleware.ts`) on all protected routes (`/dashboard`, `/channels`, `/upload`, `/calendar`, `/analytics`, `/history`, `/settings`, `/admin`): redirect unapproved, unconfirmed, suspended, rejected, or outside-date-window users to `/account-status`, and non-admin `/admin` requests to `/dashboard`.
- [x] **GATE-03**: Enforce access checks in `signIn`, `signInWithGoogle` (`src/app/actions/auth.ts`), and `src/app/auth/callback/route.ts` so post-confirmation and OAuth sign-ins route unapproved/restricted users strictly to `/account-status`.
- [x] **GATE-04**: Guard **every** workspace Server Action (`channels`, `tasks`, `drafts`, `batch`, `calendar`, `ai`, `settings`, `analytics`) and user-facing `/api/**` endpoint (including OAuth connect routes, upload initiation/status, storage sign/validate) with `requireApprovedUser()`.
- [x] **GATE-05**: Build `/account-status` page (`src/app/account-status/page.tsx`) cleanly rendering the user's exact status (*Verify Your Email*, *Pending Admin Approval*, *Access Scheduled From `<LocalTime />`*, *Access Expired on `<LocalTime />`*, or *Account Suspended/Rejected* + reason) and a working **Sign Out** button.

## 3. Instagram Tester Submission Queue, Guide Modal & OAuth Hardening (IGQ)
- [x] **IGQ-01**: Build strict URL/username normalizer (`src/lib/meta/instagram-handle.ts`): accepts `@handle`, `handle`, or `https://(www.)instagram.com/<handle>[/...]`, rejects non-Instagram hosts / query injection / traversal, validates `^[a-z0-9._]{1,30}$`, and never performs server-side HTTP fetches (zero SSRF).
- [x] **IGQ-02**: Create Server Actions (`src/app/actions/instagram-requests.ts`) allowing approved users to submit (rate-limited, capped at 5 active pending/invited handles), view, and cancel their `instagram_tester_requests`.
- [x] **IGQ-03**: Refactor/create reusable `InstagramTesterGuideModal` (`src/components/channels/instagram-connect-modal.tsx` or dedicated component) with step-by-step Creator/Business switch instructions, expected *"few hours"* review notice, and **How to Accept Tester Request** steps (*Instagram App → Settings & privacy → Website permissions → Apps and websites → Tester Invites → Accept* + `https://www.instagram.com/accounts/manage_access/`).
- [x] **IGQ-04**: Upgrade `/channels` UI with the **Submit Instagram Account for Tester Access** form, immediate post-submit guide modal popup, and status pills (*Submitted — Awaiting Invite*, *Invite Sent — Accept in Instagram*, *Connected*, *Rejected*).
- [x] **IGQ-05**: Add persistent Dashboard notification banner on `/dashboard` whenever the user has active `pending_admin` or `invite_sent` requests (showing different urgency copy once admin marks invite sent, plus a **How to Accept Request** button opening `InstagramTesterGuideModal`) until `status = 'connected'`.
- [x] **IGQ-06**: Auto-update matching `instagram_tester_requests` rows to `status = 'connected'` (`connected_at = NOW()`) inside `src/app/api/auth/instagram/callback/route.ts` whenever an OAuth connection saves `@username`.
- [x] **IGQ-07**: Patch `getInstagramAuthUrl()` in `src/lib/meta/oauth.ts` to append `override_default_response_type=true` whenever `INSTAGRAM_CONFIG_ID` is set.

## 4. Admin Panel (`/admin`) & Security Verification (ADMIN-UI)
- [x] **ADMIN-UI-01**: Conditionally render **Admin** nav link in `src/components/layout/app-shell.tsx` (`NAV_ITEMS`) only for verified admins (`isAdmin === true`).
- [x] **ADMIN-UI-02**: Build Server Actions (`src/app/actions/admin.ts`) with `requireAdminUser()`, `zod` input validation, `checkRateLimit`, anti-self-lockout checks (`targetUserId !== admin.id`), and immutable `admin_audit_logs` inserts:
  - Approve user (`pending` / `suspended` / `rejected` → `approved`)
  - Reject or suspend user with optional reason
  - Set access window (*Unlimited*, *Until Fixed Date*, *Custom Start–End UTC Range*) or clear restriction
  - Update Instagram Tester Request (`pending_admin` → `invite_sent` or `rejected` with note)
- [x] **ADMIN-UI-03**: Build `/admin` workspace (`src/app/admin/page.tsx` + client management components) with crisp sharp UI (`<= 8px` radius, `tabular-nums`, `react-hot-toast`):
  - **Users & Approvals Tab**: Filter by *Pending Approval* (`email_confirmed_at IS NOT NULL`), *Approved*, *Restricted / Expired*, and *Rejected / Suspended*; quick actions for Approve, Set Date Window modal, Suspend/Reject.
  - **Instagram Tester Queue Tab**: Shows submitted `@username`, user email, verified safe link (`https://www.instagram.com/<handle>/`), 1-click **Copy `@handle`**, **Open Meta App Roles** shortcut, **Mark Invite Sent**, and **Reject** action.
  - **Audit Log Tab**: Read-only recent admin action log table.
- [x] **ADMIN-UI-04**: Security verification & regression checks: negative privilege-escalation tests, RLS policy check for unapproved/expired JWTs, API & Server Action bypass check, `npx tsc --noEmit`, and documentation sync (`ADMIN_EMAILS` in `.env.example` & `docs/`).
