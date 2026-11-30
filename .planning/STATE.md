# Social-Hub: Project State Memory

## Current Status
- **Milestone 1 (v1.0)**: Shipped & Archived (`2026-11-29`)
- **Milestone 2 (v2.0)**: Shipped & Archived (`2026-11-30`)
- **Active Milestone**: Milestone 3 (V3 — Crash Protection, Instagram Background Scheduler & Anti-Slop UI/UX)
- **Active Phase**: Phase 13 — Anti-Slop Design System, Unified AppShell, Toasts & `cmdk` (Phase 12 complete)

---

## Confirmed V3 Architecture Decisions
1. **Scheduler (Decision 1B)**: Supabase `pg_cron` + `pg_net` $\rightarrow$ `CRON_SECRET`-protected Next.js Worker Routes (`/api/workers/instagram/initiate` & `/publish`).
2. **Storage (Decision 2A)**: Private Supabase Storage (`scheduled-videos`) **only** for scheduled IG / queued jobs, auto-deleted post-publish + daily orphan sweep.
3. **Calendar Sync (Decision 3A)**: Hybrid — keep YT/FB native scheduling + sync Calendar edits via YT/FB APIs and DB/Storage for IG/queued jobs.
4. **App Shell (Decision 4A)**: Unified collapsible Left Sidebar (`224px` / `56px`) + `48px` sticky Top Bar (replaces redundant dual-nav).
5. **UI Stack (Decision 5)**: `antislop` strict `<= 8px` radius scale, `react-hot-toast`, `zod`, and `cmdk` (`⌘K`).

---

## Milestone 3 Phased Plan
- [x] **Phase 11**: Crash Protection, Zod Validation & Safety Guards
- [x] **Phase 12**: Instagram Background Scheduler & Hybrid Calendar Sync
- [ ] **Phase 13**: Anti-Slop Design System, Unified AppShell, Toasts & `cmdk`
- [ ] **Phase 14**: Page-by-Page Minimalist UI/UX Reconstruction

---

## Production Context
- **Live App**: `https://social-hub.nilstudio.dpdns.org`
- **Database**: Supabase PostgreSQL 17 (`cpoufdzgjpqvxuanbpxj`) with active RLS
- **Custom Skill**: `antislop` (`~/.gemini/config/skills/antislop/SKILL.md`)
- **Git Branch**: `main`
