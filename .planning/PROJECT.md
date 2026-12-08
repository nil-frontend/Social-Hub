# Social-Hub: Multi-Account Video Distribution Platform

## 1. Vision & Overview
**Social-Hub** is a creator-first distribution platform enabling creators, media teams, and agencies to connect multiple social media accounts (multiple YouTube channels, Facebook pages, and Instagram Professional accounts) and distribute video content across selected channels simultaneously from a single unified workspace.

### Current State
- **Shipped Versions**:
  - `v1.0.0` (Milestone 1) — Multi-Channel YouTube Video Distribution Platform.
  - `v2.0.0` (Milestone 2) — Multi-Platform Expansion (Separated FB/IG OAuth, AI Content Engine, Content Calendar, Analytics).
  - `v3.0.0` (Milestone 3) — Crash Protection (`zod`), Private Storage Instagram Background Scheduler (`pg_cron` + `pg_net`), Hybrid Calendar Sync & Minimalist `antislop` UI/UX.
- **Active Milestone**: **Milestone 4 (V4)** — Admin Panel, User Approval & Date-Range Access Control, Instagram Tester Onboarding Queue & Meta Unified Login Hardening.

### Version 4 (V4) Core Pillars & Confirmed Decisions
1. **Admin Authority (`ADMIN_EMAILS` + Locked DB Role)**: Super-admin identity backed by server-only `ADMIN_EMAILS` env allowlist + `public.profiles.role = 'admin'` (column-level `UPDATE` strictly revoked from `authenticated`). Includes anti-self-lockout and immutable `public.admin_audit_logs`.
2. **Email Confirmation + Approval + Date-Range Access Gate**:
   - Email/password signups must verify via Supabase confirmation email (`auth.users.email_confirmed_at IS NOT NULL`) before appearing in the Admin Approval Queue; Google OAuth signups have confirmed emails automatically and enter as `pending`.
   - Existing pre-migration accounts are backfilled as `approved`; **new** signups require Admin approval (`pending` → `approved` | `rejected` | `suspended`) and optionally a fixed expiry (`access_expires_at`) or custom UTC date range (`[access_starts_at, access_expires_at]`).
   - Confirmed unapproved/restricted/expired users signing in are routed strictly to a locked `/account-status` page showing exact status/dates + Sign Out, while **all** workspace routes, Server Actions, APIs, RLS (`is_user_access_allowed(auth.uid())`), and background Instagram cron jobs fail closed.
3. **Instagram Tester Onboarding Queue & Persistent Dashboard Guide**:
   - In-app username / Instagram URL submission parser (strict host + regex validation, zero SSRF scraping) stored in `public.instagram_tester_requests`.
   - Admin queue in `/admin` with 1-click `@handle` copy, sanitized profile verification link, Meta App Roles shortcut, and **Mark Invite Sent** toggle.
   - Persistent `/dashboard` notification banner (shown until connected) with a button opening the reusable **How to Accept Request** guide modal; auto-resolves to `connected` when `/api/auth/instagram/callback` saves matching `ig.username`.
   - Patch `getInstagramAuthUrl()` in `src/lib/meta/oauth.ts` to include `override_default_response_type=true` alongside `INSTAGRAM_CONFIG_ID`.

---

## 2. Tech Stack
- **Framework**: Next.js 15 (App Router with React 19, Server Actions & API Route Handlers)
- **Backend & Database**: Supabase (PostgreSQL 17 with column-level grants & RLS, Supabase Auth, Supabase Storage for scheduled IG reels, `pg_cron` + `pg_net`, AES-256-GCM encrypted token & BYOK API key storage)
- **Validation & Notifications**: `zod` (runtime schemas), `react-hot-toast` (`6px` sharp toast notifications), `cmdk` (`⌘K` command palette)
- **Video Upload Engine**: YouTube Data API v3 Resumable Upload, Meta Graph API Resumable Upload & Instagram Reels Container Pipeline
- **Styling & UI**: Tailwind CSS configured with strict `<= 8px` radius tokens, `1px` hairline borders, `tabular-nums`, Lucide React icons
- **Languages**: TypeScript (Strict mode end-to-end)

---

## 3. Architecture & Data Model (Milestone 4 Extensions)

```mermaid
erDiagram
    PROFILES ||--o{ SOCIAL_ACCOUNTS : owns
    PROFILES ||--o{ VIDEO_DRAFTS : creates
    PROFILES ||--o{ PUBLISH_TASKS : owns
    PROFILES ||--o{ INSTAGRAM_TESTER_REQUESTS : submits
    PROFILES ||--o{ ADMIN_AUDIT_LOGS : targets
    VIDEO_DRAFTS ||--o{ PUBLISH_TASKS : distributes_to
    SOCIAL_ACCOUNTS ||--o{ PUBLISH_TASKS : executes_on

    PROFILES {
        uuid id PK
        text email
        text role "user | admin (client update revoked)"
        text approval_status "pending | approved | rejected | suspended"
        timestamptz email_confirmed_at
        timestamptz access_starts_at
        timestamptz access_expires_at
        text restriction_reason
        uuid approved_by FK
        timestamptz approved_at
    }

    INSTAGRAM_TESTER_REQUESTS {
        uuid id PK
        uuid user_id FK
        text instagram_username "lowercase normalized"
        text submitted_input
        text status "pending_admin | invite_sent | connected | rejected"
        text admin_note
        timestamptz invited_at
        timestamptz connected_at
        uuid reviewed_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    ADMIN_AUDIT_LOGS {
        uuid id PK
        uuid admin_id FK
        text action
        uuid target_user_id FK
        uuid target_request_id FK
        jsonb details
        timestamptz created_at
    }
```

---

## 4. Key Architectural Decisions (V3 + V4 Confirmed)

| Decision | Chosen Approach | Rationale |
|---|---|---|
| **Instagram Scheduler (V3-1B)** | Supabase `pg_cron` + `pg_net` → Vercel Worker Routes | Single TypeScript codebase for AES-256-GCM decryption, 2-step execution within Vercel Hobby limits. |
| **Storage Strategy (V3-2A)** | Private `scheduled-videos` bucket only for queued/IG scheduled jobs | Immediate YT/FB/IG browser streams stay fast; auto-deleted post-publish + daily orphan sweep. |
| **Admin Authority (V4-A1)** | Server-only `ADMIN_EMAILS` + locked DB `role = 'admin'` | Zero reliance on mutable `user_metadata`; breaks cleanly out of bootstrap chicken-and-egg without weakening RLS/column grants. |
| **Migration Backfill (V4-A2)** | Backfill existing users as `approved`; gate new signups only | Prevents locking out active creators and `metareviewer@nilstudio.dpdns.org` on deploy. |
| **Restricted UX (V4-A3)** | Locked `/account-status` screen + fail-closed RLS/API/Middleware | Gives users clear status/dates + Sign Out while completely isolating workspace data, routes, and REST endpoints. |
| **Scheduled Cron Policy (V4-A4)** | Pause/skip queued IG cron tasks while restricted/expired | Enforces date/suspension boundaries across background workers (`claim_due_instagram_*`) until extended/re-approved. |
| **IG Tester Resolution (V4-A5)** | Auto-mark `connected` on OAuth callback + `override_default_response_type=true` | Eliminates stale Dashboard banners automatically and fixes Meta Business Unified Login URL parameters. |
