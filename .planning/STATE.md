# Social-Hub: Project State Memory

## Current Status
- **Milestone 1 (v1.0)**: Shipped & Archived (`2026-11-29`)
- **Milestone 2 (v2.0)**: Shipped & Archived (`2026-11-30`)
- **Milestone 3 (v3.0)**: Shipped & Archived (`2026-12-01`)
- **Milestone 4 (v4.0)**: Shipped & Archived (`2026-12-14`)
- **Milestone 5 (v5.0)**: Shipped & Archived (`2026-12-14`)
- **Active Milestone**: None (Ready for `/gsd-new-milestone` — V6)

---

## Shipped V5 Highlights
1. **IG Worker Auto-Retry (`V5-A1`)**: Transient errors in `/api/workers/instagram/initiate` automatically re-queue up to **4 times** (`+1m`, `+2m`, `+4m`, `+8m`) while preserving `status = 'scheduled'` and media sources.
2. **Structured Error Telemetry + Reporting (`V5-A2`)**: `error_code`, `error_stage`, `error_details` JSONB on `publish_tasks`, plus `public.error_reports` (`'bug' | 'feature'`, RLS + Admin triage + recursive secret redaction).
3. **Full Error Visibility, `/feedback` & Scheduling Guardrails (`V5-A3`)**: Error telemetry + **Report Error** links in Calendar, `/history`, and Upload/Batch modals, unified `/feedback` Bug Report & Feature Request portal, `/admin` Errors & Reports tab, and future-schedule bounds + hover rules popover across Single/Batch/Calendar.

---

## Production Context
- **Live App**: `https://social-hub.nilstudio.dpdns.org`
- **Database**: Supabase PostgreSQL 17 (`cpoufdzgjpqvxuanbpxj`) with active RLS
- **Git Branch**: `main`
