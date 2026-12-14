# Social-Hub: Project State Memory

## Current Status
- **Milestone 1 (v1.0)**: Shipped & Archived (`2026-11-29`)
- **Milestone 2 (v2.0)**: Shipped & Archived (`2026-11-30`)
- **Milestone 3 (v3.0)**: Shipped & Archived (`2026-12-01`)
- **Milestone 4 (v4.0)**: Shipped & Archived (`2026-12-14`)
- **Active Milestone**: **Milestone 5 (V5 — Planned & Ready for Phase 19)**
- **Active Phase**: Ready to plan & execute Phase 19

---

## Confirmed V5 Architectural Decisions
1. **IG Worker Auto-Retry (`V5-A1`)**: Transient errors in `/api/workers/instagram/initiate` automatically re-queue up to **4 times** with exponential backoff (`+1m`, `+2m`, `+4m`, `+8m`) before marking Failed.
2. **Structured Error Telemetry + Reporting (`V5-A2`)**: Store `error_code`, `error_stage`, `error_details` JSONB on `publish_tasks` and persist user-submitted bug reports in `public.error_reports` (RLS + Admin triage).
3. **Full Error & Report Visibility (`V5-A3`)**: Surface error details, Retry, and **Report Issue to Admin** in Calendar modal, `/history`, Upload Progress / Batch Modals, and a new **Errors & Reports** tab in `/admin`.

---

## Milestone 5 Phased Plan
- [ ] **Phase 19**: Supabase Error Telemetry Schema & Worker Claim RPC
- [ ] **Phase 20**: Resilient IG Worker Auto-Retry & Structured Diagnostics
- [ ] **Phase 21**: Calendar/History/Upload Error UX & `/admin` Errors & Reports Tab

---

## Production Context
- **Live App**: `https://social-hub.nilstudio.dpdns.org`
- **Database**: Supabase PostgreSQL 17 (`cpoufdzgjpqvxuanbpxj`) with active RLS
- **Git Branch**: `main`
