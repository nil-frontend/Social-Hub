# Social-Hub: Multi-Account Video Distribution Platform

## 1. Vision & Overview
**Social-Hub** is a creator-first distribution platform enabling creators, media teams, and agencies to connect multiple social media accounts (multiple YouTube channels, Facebook pages, and Instagram Professional accounts) and distribute video content across selected channels simultaneously from a single unified workspace.

### Current State
- **Shipped Versions**:
  - `v1.0.0` (Milestone 1) — Multi-Channel YouTube Video Distribution Platform.
  - `v2.0.0` (Milestone 2) — Multi-Platform Expansion (Separated FB/IG OAuth, AI Content Engine, Content Calendar, Analytics).
- **Active Milestone**: Milestone 3 (V3) — Crash Protection, Instagram Background Scheduler & Anti-Slop Minimalist UI/UX Reconstruction.

### Version 3 (V3) Core Pillars & Confirmed Architecture
1. **Crash Protection & Validation (`zod`)**: Runtime schema validation across API routes & env vars, client pre-flight checks (IG format/ratio, FB `10m–30d` window), stale upload timeout cleanup, token revocation detection (`is_active = false`), and global React error boundaries.
2. **Instagram Background Scheduler & Hybrid Calendar Sync**: Upload scheduled Reels to a private Supabase Storage bucket (`scheduled-videos`), then execute a 2-step non-blocking worker via **Supabase `pg_cron` + `pg_net` -> Vercel Next.js Worker Routes** (`CRON_SECRET` secured) with automatic storage cleanup, plus YouTube/Facebook API sync on Calendar reschedule/cancel.
3. **Anti-Slop Minimalist UI/UX Reconstruction (`antislop`)**: Strict `<= 8px` border radius ceiling (`2px`, `4px`, `6px`, max `8px`), single unified collapsible left sidebar (`224px` / `56px` collapsed) + `48px` minimal top bar (`⌘K` via `cmdk`), and `react-hot-toast` notification layer.

---

## 2. Tech Stack
- **Framework**: Next.js 15 (App Router with React 19, Server Actions & API Route Handlers)
- **Backend & Database**: Supabase (PostgreSQL 17 with RLS, Supabase Auth, Supabase Storage for scheduled IG reels, `pg_cron` + `pg_net`, AES-256-GCM encrypted token storage)
- **Validation & Notifications**: `zod` (runtime schemas), `react-hot-toast` (sharp `6px` toast notifications), `cmdk` (`⌘K` command palette)
- **Video Upload Engine**: YouTube Data API v3 Resumable Upload, Meta Graph API Resumable Upload & Instagram Reels Container Pipeline
- **Styling & UI**: Tailwind CSS configured with strict `antislop` design tokens (`<= 8px` radius, `1px` hairline borders, `tabular-nums`), Lucide React icons
- **Languages**: TypeScript (Strict mode end-to-end)

---

## 3. Architecture & Data Model (Multi-Platform Extensible)

The data model is polymorphic, supporting YouTube, Facebook Pages, and Instagram Professional accounts:

```mermaid
erDiagram
    USERS ||--o{ SOCIAL_ACCOUNTS : owns
    USERS ||--o{ VIDEO_DRAFTS : creates
    VIDEO_DRAFTS ||--o{ PUBLISH_TASKS : distributes_to
    SOCIAL_ACCOUNTS ||--o{ PUBLISH_TASKS : executes_on

    USERS {
        uuid id PK
        string email
        timestamp created_at
    }

    SOCIAL_ACCOUNTS {
        uuid id PK
        uuid user_id FK
        string platform "youtube | facebook | instagram"
        string platform_account_id "Channel, Page, or IG ID"
        string account_name "Channel or Page Title"
        string account_avatar_url
        text encrypted_access_token
        text encrypted_refresh_token
        timestamp token_expires_at
        jsonb platform_metadata
        boolean is_active
        timestamp connected_at
    }

    VIDEO_DRAFTS {
        uuid id PK
        uuid user_id FK
        string title
        text description
        string[] tags
        string privacy_status "public | unlisted | private"
        boolean made_for_kids
        timestamp scheduled_publish_at
        string thumbnail_url
        string original_filename
        bigint file_size_bytes
        timestamp created_at
    }

    PUBLISH_TASKS {
        uuid id PK
        uuid draft_id FK
        uuid social_account_id FK
        string status "pending | scheduled | uploading | processing | published | failed"
        integer progress_percent
        string platform_video_id "YT/FB Video ID or IG Media ID"
        string platform_video_url
        string storage_path "Supabase Storage path for scheduled IG"
        string container_id "Meta IG container ID"
        timestamp scheduled_publish_at
        integer retry_count
        timestamp next_retry_at
        text error_message
        timestamp started_at
        timestamp completed_at
    }
```

---

## 4. Key Architectural Decisions (V3 Confirmed)

| Decision | Chosen Approach | Rationale |
|---|---|---|
| **Instagram Scheduler (1B)** | Supabase `pg_cron` + `pg_net` -> Vercel Next.js Worker Routes | Zero external vendor lock-in, single TypeScript codebase for AES-256-GCM decryption (`src/lib/crypto.ts`), 2-step split keeps calls under 3s on Vercel Hobby. |
| **Storage Strategy (2A)** | Private Supabase Storage *only* for scheduled IG / queued jobs | Immediate YT/FB/IG browser uploads stay fast with 0 storage footprint; post-publish deletion + daily `pg_cron` cleanup stays inside free tier. |
| **Calendar Sync (3A)** | Hybrid YT/FB Native + Synced API Edits + DB Queue for IG | Preserves YouTube Studio / Meta Business Suite native schedules while keeping Calendar reschedules/cancellations in sync across all platforms. |
| **Layout Shell (4A)** | Collapsible Left Sidebar (`224px`/`56px`) + `48px` Minimal Top Bar | Eliminates redundant dual navigation, exposes all 6 routes cleanly, maximizes workspace width. |
| **UI & Validation (5A)** | `antislop` (`<= 8px` radius), `react-hot-toast`, `zod`, `cmdk` | Sharp high-craft minimalist UI with zero slop, runtime safety against malformed API inputs, and keyboard-first navigation. |
