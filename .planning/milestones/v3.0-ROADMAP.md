# Social-Hub: Roadmap (Milestone 3 - V3)

## Milestone 3: Crash Protection, Instagram Scheduler & Anti-Slop UI/UX Reconstruction

```mermaid
flowchart TD
    M2["Milestone 2: Meta, AI, Calendar & Analytics (v2.0)"] --> P11["Phase 11: Crash Protection, Zod Validation & Safety Guards"]
    P11 --> P12["Phase 12: Instagram Background Scheduler & Hybrid Calendar Sync"]
    P12 --> P13["Phase 13: Anti-Slop Design Tokens, Unified AppShell, Toasts & cmdk"]
    P13 --> P14["Phase 14: Page-by-Page Minimalist UI/UX Reconstruction"]
```

---

### Archive Reference
- [x] **Milestone 1 (v1.0)**: Shipped `2026-11-29`. See [.planning/milestones/v1.0-ROADMAP.md](milestones/v1.0-ROADMAP.md)
- [x] **Milestone 2 (v2.0)**: Shipped `2026-11-30`. See [.planning/milestones/v2.0-ROADMAP.md](milestones/v2.0-ROADMAP.md)

---

### [x] Phase 11: Crash Protection, Zod Validation & Safety Guards
- [x] Install `zod` and add strict request/env validation helpers across API routes.
- [x] Fix immediate scheduling safety gap: prevent Instagram from silently publishing immediately when scheduled, and enforce/warn on Facebook's `10 min – 30 day` window.
- [x] Add pre-flight client video inspection (`duration`, `size`, `MIME`, aspect ratio) before upload starts.
- [x] Detect revoked/expired tokens (`190` / `invalid_grant`) $\rightarrow$ mark channel `is_active = false` + surface reconnect prompt.
- [x] Auto-timeout stale `"uploading"` / `"initiating"` tasks (`> 1h`) and add Next.js `error.tsx` / `global-error.tsx` boundaries.

### [x] Phase 12: Instagram Background Scheduler & Hybrid Calendar Sync
- [x] Supabase migration: enable `pg_cron` & `pg_net`, extend `publish_tasks` (`storage_path`, `container_id`, `scheduled_publish_at`, `retry_count`, `next_retry_at`, `'scheduled'`), and create private `scheduled-videos` bucket + RLS.
- [x] Implement resumable upload to Supabase Storage for scheduled IG / queued (>30d FB) jobs without slowing down immediate YT/FB/IG browser streams.
- [x] Build `CRON_SECRET`-secured 2-step Next.js workers (`/api/workers/instagram/initiate` and `/api/workers/instagram/publish`) triggered every 1 min by `pg_cron` + `pg_net`, with atomic DB locking, 30s encoding retries, and immediate temp-file cleanup.
- [x] Add daily `pg_cron` orphan storage cleanup (>7 days) and `Retry` action for failed storage-backed tasks.
- [x] Implement Hybrid Calendar Sync in `/calendar`: sync reschedule/cancel actions with YouTube API, Facebook Graph API, and queued Storage/DB tasks.

### [x] Phase 13: Anti-Slop Design System, Unified AppShell, Toasts & `cmdk`
- [x] Install `react-hot-toast` and `cmdk`.
- [x] Enforce `antislop` rules in `tailwind.config.ts` and `globals.css`: max `8px` radius (`2px`/`4px`/`6px`/`8px`), hairline borders, `tabular-nums`, zero pills/blur/gradients.
- [x] Build `AppShell` replacing dual `GlobalNav` + `DashboardLayout`: collapsible left sidebar (`224px` / `56px` with `[` shortcut + tooltips), minimal `48px` sticky top bar, `⌘K` Command Palette (`cmdk`), and `react-hot-toast` Toaster (`6px` radius).
- [x] Build clean core UI primitives (`Button`, `Card`, `Badge`, `AlertBanner`, `Input`, `Textarea`).

### [x] Phase 14: Page-by-Page Minimalist UI/UX Reconstruction
- [x] Refactor `/dashboard`, `/channels`, `/upload` (`UploadWizard`, `BatchUploadWizard`, `SchedulePicker`), `/calendar`, `/analytics`, `/history`, `/login`, and `/` onto the new sharp UI layer.
- [x] Wire `react-hot-toast` feedback and compact inline platform constraint warnings across all user workflows.
- [x] Run full verification (`tsc --noEmit`, `npm run build`, and `antislop` compliance audit across all components).
