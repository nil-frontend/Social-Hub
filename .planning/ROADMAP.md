# Social-Hub: Roadmap (Milestone 5 - V5)

## Milestone 5: Instagram Worker Resilience, Structured Error Telemetry & Admin Error Reporting

```mermaid
flowchart TD
    M4["Milestone 4 (v4.0): Admin & Access Gate"] --> P19["Phase 19: Error Telemetry Schema, error_reports & Claim RPC"]
    P19 --> P20["Phase 20: Resilient IG Worker Auto-Retry (+1m/+2m/+4m/+8m) & Error Capture"]
    P20 --> P21["Phase 21: Calendar/History/Upload Error UX & /admin Errors & Reports Tab"]
```

---

### Archive Reference
- [x] **Milestone 1 (v1.0)**: Shipped `2026-11-29`. See [.planning/milestones/v1.0-ROADMAP.md](milestones/v1.0-ROADMAP.md)
- [x] **Milestone 2 (v2.0)**: Shipped `2026-11-30`. See [.planning/milestones/v2.0-ROADMAP.md](milestones/v2.0-ROADMAP.md)
- [x] **Milestone 3 (v3.0)**: Shipped `2026-12-01`. See [.planning/milestones/v3.0-ROADMAP.md](milestones/v3.0-ROADMAP.md)
- [x] **Milestone 4 (v4.0)**: Shipped `2026-12-14`. See [.planning/milestones/v4.0-ROADMAP.md](milestones/v4.0-ROADMAP.md)

---

### [x] Phase 19: Supabase Error Telemetry Schema & Worker Claim RPC
- [x] Add `error_code`, `error_stage`, `error_details` (`JSONB`) columns to `public.publish_tasks`.
- [x] Create `public.error_reports` table (`report_type`: `'bug' | 'feature'`, `status`: `'open' | 'investigating' | 'planned' | 'resolved'`) with tenant-scoped RLS (`is_user_access_allowed(auth.uid())`) and indexes.
- [x] Update `public.claim_due_instagram_initiate_tasks` to respect `pt.next_retry_at` and return `pt.retry_count`.
- [x] Apply migration in Supabase and sync `docs/database/full_production_schema.sql`.

### [x] Phase 20: Resilient IG Worker Auto-Retry & Structured Diagnostics
- [x] Add `parseMetaErrorDetails()` in `src/lib/meta/token-manager.ts` capturing code, subcode, transient flag, and `fbtrace_id`.
- [x] Upgrade `POST /api/workers/instagram/initiate` for exponential backoff auto-retries (`+1m`, `+2m`, `+4m`, `+8m`, max 4) on transient failures.
- [x] Persist sanitized `error_code`, `error_stage`, `error_details` across Job A, Job B, immediate uploads, and clear them cleanly on retry/success.

### [x] Phase 21: Error UX, `/feedback` (Bug & Feature Reports) & `/admin` Errors & Reports Tab
- [x] Add `submitErrorReportAction` & `getMyErrorReportsAction` (`src/app/actions/error-reports.ts`) with Zod validation, rate limits, and secret redaction.
- [x] Build unified `/feedback` page (Bug Reports + Feature Requests tabs, editable pre-filled error payload from URL params/`taskId`, and user's submitted items status tracker) linked in Sidebar & `⌘K` Command Palette.
- [x] Upgrade Calendar `RescheduleModal`, `/history`, `UploadProgressModal`, and `BatchDispatchModal` to display saved error diagnostics, Retry controls, and **Report Error** button routing straight to `/feedback` with that error pre-filled and editable.
- [x] Add **Errors & Reports** tab in `/admin` filtering Bug Reports, Feature Requests, and Auto System Failures with triage (`Open` / `Investigating` / `Planned` / `Resolved`), audit logging, and diagnostic viewer.
- [x] Update documentation and run full typecheck, lint, build, and security verification.
