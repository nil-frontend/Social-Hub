# Social-Hub: Project State Memory

## Current Status
- **Milestone 1 (v1.0)**: Shipped & Archived (`2026-11-29`)
- **Milestone 2 (v2.0)**: Shipped & Archived (`2026-11-30`)
- **Milestone 3 (v3.0)**: Shipped & Archived (`2026-12-01`)
- **Milestone 4 (v4.0)**: Shipped & Archived (`2026-12-14`)
- **Milestone 5 (v5.0)**: Shipped & Archived (`2026-12-14`)
- **Post-v5 Shipped Fixes (`2026-12-19`, local `main`)**:
  - `d3ef3f7` — Fixed `error_reports` insert (`permission denied` from `status` grant mismatch)
  - `3dd64f4` — Added Bulk Scheduled Uploads (`/history/batches`, `/history/batches/[batchId]`), `video_drafts.batch_id`, batch editor/rescheduler & guarded non-live `delete` batch deletion
  - `1ea40a6` — Synced `full_production_schema.sql`, README, docs & `/privacy`
- **Milestone 6 (v6.0)**: **Shipped & Archived (`2026-12-20`)** — Remote MCP Server (Phases 22–26, `MCP-01`..`MCP-20`). See [.planning/milestones/v6.0-ROADMAP.md](milestones/v6.0-ROADMAP.md) & [.planning/milestones/v6.0-REQUIREMENTS.md](milestones/v6.0-REQUIREMENTS.md).
- **Active Milestone**: None (all `v6.0` code/docs/migrations are complete and verified in working tree, **uncommitted** on local `main`)
- **Next Action**: Commit/push Milestone 6 changes when ready (optionally tag `v6.0`), or run `/gsd-new-milestone`

---

## Production Context
- **Live App**: `https://social-hub.nilstudio.dpdns.org`
- **Database**: Supabase PostgreSQL 17 (`cpoufdzgjpqvxuanbpxj`) — RLS active on all tables, including `mcp_api_tokens`, `mcp_audit_logs`, `mcp_oauth_clients`, `mcp_oauth_codes`
- **Git Branch**: `main` (uncommitted `v6.0` changes in working tree; prior local commits `d3ef3f7`, `3dd64f4`, `1ea40a6`)
