# Social-Hub: Project State Memory

## Current Status
- **Milestone 1 (v1.0)**: Shipped & Archived (`2026-11-29`)
- **Milestone 2 (v2.0)**: Shipped & Archived (`2026-11-30`)
- **Milestone 3 (v3.0)**: Shipped & Archived (`2026-12-01`)
- **Active Milestone**: **Milestone 4 (V4 — Shipped & Verified)**
- **Active Phase**: Milestone 4 Complete (Phases 15–18)

---

## Confirmed V4 Architectural Decisions
1. **Admin Authority (`A1`)**: Server-only `ADMIN_EMAILS` env allowlist + locked `public.profiles.role = 'admin'` (column-level `UPDATE` revoked from `authenticated`).
2. **Existing Users Backfill (`A2`)**: Backfill existing confirmed users as `approved` during Phase 15 migration so active accounts and `metareviewer@nilstudio.dpdns.org` stay active; gate **new** signups (`pending` until admin approval after email confirmation).
3. **Restricted / Unapproved UX (`A3`)**: Route confirmed unapproved/restricted/expired users to a dedicated locked `/account-status` page showing exact status/dates + Sign Out, while blocking all workspace routes, APIs, Server Actions, and DB RLS (`is_user_access_allowed(auth.uid())`).
4. **Scheduled Cron Policy (`A4`)**: Pause/skip queued Instagram cron jobs (`claim_due_instagram_initiate_tasks`, `claim_due_instagram_publish_tasks`) for suspended or date-expired accounts until extended/re-approved.
5. **Instagram Onboarding & OAuth Fix (`A5`)**: Auto-mark `instagram_tester_requests` as `connected` in `/api/auth/instagram/callback` when `@username` connects, provide Copy/@link/Meta Roles shortcut in `/admin`, and add `override_default_response_type=true` to `getInstagramAuthUrl()`.

---

## Milestone 4 Phased Plan
- [x] **Phase 15**: Database Schema, Access Control Functions & Migration
- [x] **Phase 16**: Fail-Closed Auth Gate, Date Restrictions & `/account-status`
- [x] **Phase 17**: Instagram Tester Submission Queue, Guide Modal, Dashboard Banner & OAuth Fix
- [x] **Phase 18**: Admin Panel (`/admin`), Audit Log & Security Verification

---

## Production Context
- **Live App**: `https://social-hub.nilstudio.dpdns.org`
- **Database**: Supabase PostgreSQL 17 (`cpoufdzgjpqvxuanbpxj`) with active RLS
- **Git Branch**: `main`
