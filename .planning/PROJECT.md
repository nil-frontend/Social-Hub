# Social-Hub: Multi-Account Video Distribution Platform

## 1. Vision & Overview
**Social-Hub** is a creator-first distribution platform enabling creators, media teams, and agencies to connect multiple social media accounts (multiple YouTube channels, Facebook pages, and Instagram Professional accounts) and distribute video content across selected channels simultaneously from a single unified workspace.

### Current State
- **Shipped Versions**:
  - `v1.0.0` (Milestone 1) — Multi-Channel YouTube Video Distribution Platform.
  - `v2.0.0` (Milestone 2) — Multi-Platform Expansion (Separated FB/IG OAuth, AI Content Engine, Content Calendar, Analytics).
  - `v3.0.0` (Milestone 3) — Crash Protection (`zod`), Private Storage Instagram Background Scheduler (`pg_cron` + `pg_net`), Hybrid Calendar Sync & Minimalist `antislop` UI/UX.
  - `v4.0.0` (Milestone 4) — Admin Panel (`/admin`), User Approval & Date-Range Access Control, Instagram Tester Onboarding Queue & Meta Unified Login Hardening.
  - `v5.0.0` (Milestone 5) — IG Worker Exponential Backoff Retries (`+1m/+2m/+4m/+8m`), Structured Error Telemetry, Pre-Filled `/feedback` Portal (Bug Reports & Feature Requests), `/admin` Errors & Reports Triage & Scheduling Guardrails.
  - `v6.0.0` (Milestone 6) — Social-Hub Remote MCP Server (Streamable HTTP `/api/mcp`, 28 tools, 4 resources, 3 prompts, Scoped SHA-256 PATs, OAuth 2.1 + PKCE `S256` discovery & consent, `/upload?draft=<id>` handoff, optional zero-dependency `social-hub-mcp-stdio` bridge, `node --test` security suite & docs/DPDP sync). Shipped & archived `2026-12-20`.
- **Active Milestone**: None — ready to commit/tag `v6.0` or start next milestone (`/gsd-new-milestone`).

### Version 6 (V6) Core Pillars (Planned)
1. **Remote Streamable HTTP MCP Endpoint (`POST / GET /api/mcp`)**: Standards-compliant MCP server hosted natively inside Next.js 15 / Vercel — zero extra infrastructure.
2. **Defense-in-Depth Dual Auth**: Phase 22 ships scoped SHA-256-hashed Personal Access Tokens (`sh_mcp_...` in `/settings`, live `is_user_access_allowed()` gate, instant revoke); Phase 26 adds OAuth 2.1 PKCE + RFC 9728 discovery for one-click Claude/ChatGPT connectors.
3. **Full Workspace Coverage (Read → AI → Drafts → Schedule/Edit → Guarded Delete)**: Reusable service layer (`src/lib/mcp/services/`) exposing read tools, MCP resources, workflow prompts, Gemini metadata generation, SSRF-safe hosted URL validation & headless IG/FB scheduling, `/upload?draft=<id>` handoff links for local MP4s, batch editing/rescheduling, and `mcp:delete`-scoped `dryRun`-first cancellations/deletions.

### Version 5 (V5) Core Pillars & Confirmed Decisions
1. **Resilient IG Worker Auto-Retry (`V5-A1`)**: Transient failures in `POST /api/workers/instagram/initiate` (including Meta `"An unexpected error has occurred. Please retry your request later."`, HTTP 5xx, timeouts, or transient CDN fetch errors) automatically re-queue up to **4 retries** with exponential backoff (`+1m`, `+2m`, `+4m`, `+8m`) while keeping `status = 'scheduled'` until exhausted.
2. **Structured Error Telemetry & Feedback/Reports Table (`V5-A2`)**: Extend `public.publish_tasks` with `error_code`, `error_stage`, and `error_details` (`jsonb` — sanitized, zero tokens/secrets), and create `public.error_reports` (`report_type`: `'bug' | 'feature'`) for both pre-filled/manual Bug Reports and Feature Requests with RLS (`is_user_access_allowed(auth.uid())`) and Admin triage (`open` → `investigating` / `planned` → `resolved`).
3. **End-to-End Error Visibility, Pre-Filled `/feedback` Page & Admin Triage (`V5-A3`)**: Expose saved `error_message`, `error_code`, actionable hints, **Retry**, and a **"Report Error"** button across Calendar (`RescheduleModal`), Publish History (`/history`), Upload Progress & Batch Modals that routes to `/feedback` (the unified **Bug Report & Feature Request** page) with the error pre-filled and editable before submitting—backed by a dedicated **Errors & Reports** tab in `/admin`.

---

## 2. Tech Stack
- **Framework**: Next.js 15 (App Router with React 19, Server Actions & API Route Handlers)
- **Backend & Database**: Supabase (PostgreSQL 17 with column-level grants & RLS, Supabase Auth, Supabase Storage for scheduled IG reels, `pg_cron` + `pg_net`, AES-256-GCM encrypted token & BYOK API key storage)
- **Validation & Notifications**: `zod` (runtime schemas), `react-hot-toast`, `cmdk` (`⌘K` command palette)
- **Video Upload Engine**: YouTube Data API v3 Resumable Upload, Meta Graph API Resumable/Hosted URL Upload & Instagram Reels Container Pipeline
- **Styling & UI**: Tailwind CSS (`<= 8px` crisp borders, `tabular-nums`, Lucide UI icons + official Simple Icons `<PlatformIcon />`)
- **Languages**: TypeScript (Strict mode end-to-end)

---

## 3. Data Model Extensions (Milestone 5)

```mermaid
erDiagram
    PROFILES ||--o{ ERROR_REPORTS : submits
    PUBLISH_TASKS ||--o{ ERROR_REPORTS : referenced_by

    PUBLISH_TASKS {
        uuid id PK
        text status
        text error_message
        text error_code "e.g. META_2, YT_invalidTags"
        text error_stage "e.g. ig_initiate, ig_publish, yt_initiate"
        jsonb error_details "sanitized code, subcode, fbtrace_id, attempt history"
        integer retry_count
        timestamptz next_retry_at
    }

    ERROR_REPORTS {
        uuid id PK
        uuid user_id FK
        text report_type "bug | feature"
        uuid task_id FK "nullable"
        text platform "nullable"
        text channel_name "nullable"
        text route "e.g. /calendar, /history, /upload, /feedback"
        text error_code "nullable"
        text title
        text error_summary "nullable"
        text user_note "editable description / steps"
        jsonb diagnostic_payload
        text status "open | investigating | planned | resolved"
        text admin_note "nullable"
        uuid resolved_by FK "nullable"
        timestamptz resolved_at "nullable"
        timestamptz created_at
        timestamptz updated_at
    }
```

---

## 4. Key Architectural Decisions (V3–V5)

| Decision | Chosen Approach | Rationale |
|---|---|---|
| **Instagram Scheduler (V3-1B)** | Supabase `pg_cron` + `pg_net` → Vercel Worker Routes | Single TypeScript codebase for AES-256-GCM decryption & worker orchestration. |
| **IG Job A Auto-Retry (V5-A1)** | Up to 4 exponential retries (`+1m`, `+2m`, `+4m`, `+8m`) on transient errors | Prevents transient Meta Graph API / external URL fetch blips (`code: 2`) from killing scheduled drops on attempt 0. |
| **Structured Error Storage (V5-A2)** | `publish_tasks` (`error_code`, `error_stage`, `error_details`) + `error_reports` (`bug \| feature`) | Captures exact API/worker diagnostic context automatically without leaking tokens, while storing both Bug Reports and Feature Requests in one schema. |
| **Unified Error & `/feedback` UX (V5-A3)** | Pre-filled `/feedback` page + Calendar/History/Upload alerts + `/admin` tab | Users see why any drop failed, click **Report Error** to land on `/feedback` with the error pre-filled & editable, or submit Feature Requests anytime. |
