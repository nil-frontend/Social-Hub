# Social-Hub: Requirements Matrix (Milestone 5 - V5)

**Milestone**: V5 - Instagram Worker Resilience, Structured Error Telemetry & Admin Error Reporting  
**Status**: Planned (Approved Decisions V5-A1 through V5-A3)

---

## 1. Database Schema & Worker Claim RPCs (ERR-DB)
- [x] **ERR-DB-01**: Extend `public.publish_tasks` with `error_code TEXT`, `error_stage TEXT`, and `error_details JSONB`.
- [x] **ERR-DB-02**: Create `public.error_reports` (`id`, `user_id`, `report_type` `'bug' | 'feature'`, `task_id`, `platform`, `channel_name`, `route`, `error_code`, `title`, `error_summary`, `user_note`, `diagnostic_payload JSONB`, `status` `'open' | 'investigating' | 'planned' | 'resolved'`, `admin_note`, `resolved_by`, `resolved_at`, `created_at`, `updated_at`) with indexes (`user_id`, `report_type`, `status`, `created_at`) and strict RLS (`authenticated` owner `INSERT`/`SELECT` gated by `is_user_access_allowed(auth.uid())`; admin triage via `service_role` only).
- [x] **ERR-DB-03**: Update `public.claim_due_instagram_initiate_tasks(p_limit)` to filter `(pt.next_retry_at IS NULL OR pt.next_retry_at <= NOW())` and return `pt.retry_count` so backoff retries run cleanly without early re-claims.
- [x] **ERR-DB-04**: Apply live Supabase migration and keep `docs/database/full_production_schema.sql` 100% synced.

## 2. IG Worker Backoff & Structured Error Capture (ERR-WORK)
- [ ] **ERR-WORK-01**: Add `parseMetaErrorDetails()` in `src/lib/meta/token-manager.ts` capturing `code`, `subcode`, `fbtraceId`, `isTransient`, `userTitle`, `userMsg`, and formatted message (never exposing tokens/headers).
- [ ] **ERR-WORK-02**: Upgrade `POST /api/workers/instagram/initiate` (Job A) to classify transient vs permanent errors (`code === 2`, `is_transient === true`, HTTP 5xx, timeouts/network errors, transient `video_url` fetch blips): re-queue up to **4 automatic retries** (`+1m`, `+2m`, `+4m`, `+8m` backoff) keeping `status = 'scheduled'`, `container_id = null`, `retry_count = retry_count + 1`, and recording last attempt diagnostic details.
- [ ] **ERR-WORK-03**: Mark `status = 'failed'` only when permanent (e.g., error `190` revoked token, invalid permissions, validation error) or after all 4 initiate retries are exhausted; preserve `storage_path` / `hosted_video_url` cleanly until manual retry exhaustion (`>= 10`) or cancellation so creators can still click manual **Retry**.
- [ ] **ERR-WORK-04**: Persist structured `error_code`, `error_stage`, and `error_details` across Job A (`ig_initiate`), Job B (`ig_publish`), immediate/schedule/YouTube failure updates (`updatePublishTask`), and clear those fields on successful publish or retry re-queue.

## 3. User Error Visibility, `/feedback` (Bug Report & Feature Request) & `/admin` Triage (ERR-UI)
- [ ] **ERR-UI-01**: Build `src/app/actions/error-reports.ts` (`submitErrorReportAction`, `getMyErrorReportsAction`) with `requireApprovedUser()`, Zod validation supporting both `'bug'` and `'feature'`, rate limiting, `task_id` ownership verification, and deep secret redaction before persisting `diagnostic_payload`.
- [ ] **ERR-UI-02**: Build unified `/feedback` page (`src/app/feedback/page.tsx` + client form/history) linked from Sidebar & `⌘K` Command Palette with a **Bug Report** and **Feature Request** switcher, editable pre-filled error fields when opened from a failed upload (`?type=bug&taskId=...`), and the user's live submission status list (`Open`, `Investigating`, `Planned`, `Resolved` + admin note).
- [ ] **ERR-UI-03**: Upgrade Calendar `RescheduleModal` ([reschedule-modal.tsx](file:///p:/antygravity-projects/Social-Hub/src/components/calendar/reschedule-modal.tsx)) and [`getScheduledDrops`](file:///p:/antygravity-projects/Social-Hub/src/app/actions/calendar.ts) to expose `errorCode`, `errorStage`, `retryCount`, `canRetry`, human-readable hints, **Retry** action (for retryable IG tasks), **Copy Diagnostic**, and **Report Error** button deep-linking straight to `/feedback` with that task's error pre-filled & editable.
- [ ] **ERR-UI-04**: Upgrade Publish History (`/history`) & `UploadProgressModal` / `BatchDispatchModal` to show `error_code` / `error_stage` badges cleanly alongside **Report Error** buttons opening `/feedback` pre-filled with the exact error details.
- [ ] **ERR-UI-05**: Add **Errors & Reports** tab to `/admin` ([admin-console.tsx](file:///p:/antygravity-projects/Social-Hub/src/components/admin/admin-console.tsx) + [admin.ts](file:///p:/antygravity-projects/Social-Hub/src/app/actions/admin.ts)) listing user-submitted **Bug Reports**, **Feature Requests** (triage: `Open` / `Investigating` / `Planned` / `Resolved` + `admin_note` + `admin_audit_logs`), and recent automatic `publish_tasks` failures with full JSON diagnostic inspection and pagination.
- [ ] **ERR-UI-06**: Update `docs/` (`FEATURES.md`, `DATABASE.md`, `ARCHITECTURE.md`, `SECURITY.md`) and verify with `npx tsc --noEmit`, `npm run lint`, `npm run build`, and security checks.
