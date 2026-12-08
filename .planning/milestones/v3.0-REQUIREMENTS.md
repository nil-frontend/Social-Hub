# Social-Hub: Requirements Matrix (Milestone 3 - V3)

**Milestone**: V3 - Reliability, Instagram Background Scheduler & Minimalist UI/UX Reconstruction  
**Status**: Active (Approved Architectural Decisions 1B, 2A, 3A, 4A, 5A)

---

## 1. Crash Protection, Validation & Safety Guards (CRASH)
- [x] **CRASH-01**: Add `zod` runtime request validation across upload, auth, calendar, and worker API routes, returning structured JSON `400` errors instead of unhandled crashes.
- [x] **CRASH-02**: Immediate Instagram Scheduling Safety Guard in `UploadWizard` & `SchedulePicker` — prevent silent immediate publication when Schedule mode is active before/without background storage backing, and show explicit inline warning for Facebook's `10 min – 30 day` native scheduling window.
- [x] **CRASH-03**: Pre-flight client video inspection (`duration`, `fileSize`, `MIME`, `width/height` aspect ratio) before upload starts, warning/blocking incompatible formats per selected platform.
- [x] **CRASH-04**: Token revocation & expiry detection (Meta code `190`, Google `invalid_grant`): mark `social_accounts.is_active = false`, persist actionable reconnect error on `publish_tasks`, and surface persistent reconnect banner.
- [x] **CRASH-05**: Stale task recovery & retry — auto-expire `"uploading"` / `"initiating"` tasks older than 1 hour to `"failed"` and provide a `Retry` action on failed tasks backed by Storage.
- [x] **CRASH-06**: Global Next.js error boundaries (`src/app/error.tsx`, `src/app/global-error.tsx`) for clean recovery UI on unexpected runtime exceptions.

## 2. Instagram Background Scheduler & Hybrid Calendar Sync (SCHED)
- [x] **SCHED-01**: Database migration enabling Supabase `pg_cron` + `pg_net` and extending `publish_tasks` (`storage_path`, `container_id`, `scheduled_publish_at`, `retry_count`, `next_retry_at`, `'scheduled'` status) + private `scheduled-videos` Supabase Storage bucket with user-scoped RLS.
- [x] **SCHED-02**: Scheduled upload flow uploads video **only** for scheduled IG / queued jobs (FB >30d) to Supabase Storage via resumable upload, leaving immediate YT/FB/IG browser streams fast with zero storage overhead.
- [x] **SCHED-03**: `pg_cron` + `pg_net` 1-minute ticker triggering `CRON_SECRET`-protected Next.js worker routes:
  - **Worker A (`/api/workers/instagram/initiate`)**: Atomic SQL lock (`scheduled -> processing`), generate signed URL, call `POST /{ig-user-id}/media`, save `container_id`, set `next_retry_at = NOW() + 45s`.
  - **Worker B (`/api/workers/instagram/publish`)**: Check `status_code`; if `IN_PROGRESS` retry +30s (max 5 attempts); if `FINISHED`, call `POST /{ig-user-id}/media_publish`, mark `published`, and delete temp file from Supabase Storage.
- [x] **SCHED-04**: Daily `pg_cron` orphan cleanup sweeping Storage objects older than 7 days whose tasks are already completed/canceled.
- [x] **SCHED-05**: Hybrid Calendar Sync — rescheduling or canceling drops in `/calendar` calls YouTube `videos.update`/`delete`, Facebook `POST`/`DELETE /{video_id}`, or updates/cancels queued `publish_tasks` & deletes queued Storage objects.

## 3. Anti-Slop Design System, App Shell & Notifications (UI)
- [x] **UI-01**: Refactor `tailwind.config.ts` and global CSS tokens under `antislop` discipline: strict border radius ceiling `<= 8px` (`2px`, `4px`, `6px`, max `8px`), `1px` hairline borders, `tabular-nums`, zero pill buttons/blur/gratuitous gradients.
- [x] **UI-02**: Replace competing `GlobalNav` + `DashboardLayout` with unified `AppShell`: collapsible left sidebar (`224px` expanded / `56px` collapsed with `[` shortcut + tooltips) + `48px` sticky top bar (breadcrumb, `⌘K` trigger, max 1 primary CTA).
- [x] **UI-03**: Integrate `react-hot-toast` with sharp `6px` radius styling, `1px` border, and semantic icons (`emerald` success, `amber` warning, `rose` error) across all client mutations.
- [x] **UI-04**: Integrate `cmdk` (`⌘K` Command Palette) for instant keyboard jump to pages, actions, and channels.
- [x] **UI-05**: Rebuild core sharp primitives (`Button`, `Card`, `Badge`, `AlertBanner`, `Input`, `Textarea`) replacing bubbly `apple/*` styles.

## 4. Full Page UI/UX Reconstruction (RECON)
- [x] **RECON-01**: Reconstruct `/dashboard` (compact KPI strip with `tabular-nums`, upcoming queue table, token health alerts).
- [x] **RECON-02**: Reconstruct `/channels` (crisp connection cards, semantic status badges, token health warning + reconnect triggers).
- [x] **RECON-03**: Reconstruct `/upload` (`UploadWizard`, `BatchUploadWizard`, `SchedulePicker` with inline platform constraint warnings & `react-hot-toast` feedback).
- [x] **RECON-04**: Reconstruct `/calendar` (clean `6px` grid, `4px` status tags, sharp reschedule/cancel modal synced with external APIs).
- [x] **RECON-05**: Reconstruct `/analytics` (high-density metric cards, crisp comparative charts, leaderboard).
- [x] **RECON-06**: Reconstruct `/history` (clean distribution log table with status badges, external links, and Retry actions).
- [x] **RECON-07**: Reconstruct `/login` & landing `/` with matching sharp minimalist aesthetic (`<= 8px` radius).
