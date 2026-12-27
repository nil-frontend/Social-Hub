<div align="center">

# Social-Hub

**One video upload. Every channel published.**

A full-stack multi-account video distribution, AI metadata studio, and cross-platform scheduling platform for **YouTube**, **Facebook Pages**, and **Instagram Professional (Reels)**.

[![Next.js 15](https://img.shields.io/badge/Next.js-15.5-0a0a0a?style=flat-square&logo=next.js)](https://nextjs.org/)
[![React 19](https://img.shields.io/badge/React-19.3-0066cc?style=flat-square&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%7C%20RLS%20%7C%20Storage%20%7C%20pg__cron-3ecf8e?style=flat-square&logo=supabase)](https://supabase.com/)
[![Google Gemini](https://img.shields.io/badge/Gemini-Interactions%20API-4285F4?style=flat-square&logo=googlegemini)](https://ai.google.dev/)

[Overview](./docs/OVERVIEW.md) · [Architecture](./docs/ARCHITECTURE.md) · [Features](./docs/FEATURES.md) · [Database & SQL Replica](./docs/DATABASE.md) · [Security](./docs/SECURITY.md) · [AI Maintenance Guide](./docs/MAINTENANCE_AND_AI_GUIDE.md)

</div>

---

## Why Social-Hub?

Managing multiple channels across YouTube, Facebook Pages, and Instagram means uploading heavy MP4s repeatedly, reformatting descriptions/hashtags per network, and dealing with Instagram's lack of native future scheduling. Social-Hub unifies the entire distribution lifecycle inside a clean monochrome workspace:

- **Direct-to-Platform Streaming (Up to 1 GB):** Browser-to-Google Resumable Upload (`PUT` with smooth speed tracking & custom YouTube thumbnail + automatic **YouTube Playlist** assignment via `GET /api/youtube/playlists` and `POST /api/youtube/playlists/add-video`), Meta Instagram Resumable `rupload`, and chunked Facebook Page upload proxies with real-time progress, pre-flight validation, and an **8-second publish grace countdown** before immediate dispatches.
- **Single Studio + 15-Video Batch Queue & Unified Drafts:** Drop up to 15 clips at once, preview queued clips in an interactive video player modal, auto-clean filenames, copy comma-separated tags in one click, paste YouTube tag lists, default privacy to **Public (on release)**, reorder via drag-and-drop with instant staggered interval recalculation (`4h`, `8h`, `12h`, `24h`, `48h`, `weekly`), paste titles in bulk, save/restore unified **Batch Drafts** (`draft_type='batch'`, auto-matching re-attached files), and dispatch non-blocking background uploads with **Undo**.
- **Automated Instagram Scheduling (>50 MB Supported) & Self-Healing Channels:** Queues `<= 50 MB` clips in private Supabase Storage or validates `> 50 MB` Google Drive / Dropbox / direct HTTPS MP4 URLs (SSRF & DNS-pinned probe) and publishes automatically via `pg_cron` → `pg_net` → Next.js cron workers. Channels automatically self-heal expiring avatar URLs via `/api/channels/[channelId]/refresh-avatar` and guide Meta testers cleanly through both the Instagram and Facebook Tester verification queues.
- **Gemini AI Metadata Engine (BYOK + 40*/50* Guidance):** Generates multi-tone titles (`viral`, `educational`, `storytelling`), hooks, timestamps, YouTube-compliant tags (`< 480` chars), and platform hashtags using each user's AES-256-GCM encrypted Gemini API key (configured & live-verified in **Settings**) or an optional server fallback, with actionable Settings key guidance on upstream `40*`/`50*` errors.
- **Calendar, Analytics, Bulk Scheduled Editor, History & PWA Offline Support:** Monthly calendar with live YouTube/Facebook reschedule & cancellation sync, unified live-vs-scheduled task resolution (`resolveEffectiveTaskStatus`), cross-platform analytics leaderboard (paginated), server-paginated Publish History (`/history`, `20/page`) with a dedicated **Bulk Scheduled Uploads** manager (`/history/batches` & `/history/batches/[batchId]`) for editing unposted titles/descriptions/tags/YouTube thumbnails, auto-stagger rescheduling, and non-live scheduled-only **Delete Batch** (`delete` confirmation), Saved Drafts (`12/page`), one-click retry for failed scheduled Instagram drops, **Feedback / Bug Reports** (`/feedback`), and an installable **PWA** (`manifest.ts`, `public/sw.js`, `offline.html`) with live offline status banners.
- **Auth Recovery, Admin Governance, Danger Zone & Indian Compliance:** Email + Google Sign-In, **Forgot Password** email recovery flow (`/login?mode=forgot` → `/auth/callback` → `/reset-password` guarded by a single-use HMAC recovery cookie), verified email + Admin Approval & Date-Window gating (paginated `/admin`, `/account-status`, `ADMIN_EMAILS`, `admin_audit_logs`), fail-closed **Danger Zone** self-serve account & media erasure (`/settings`), full **OpenGraph / Twitter / WhatsApp / Telegram** social link previews, and Indian legal compliance pages (`/privacy`, `/terms`, `/grievance`, `/data-deletion`, `/cookies`) covering **DPDP Act, 2023** & **IT Rules, 2021**.
- **Defense-in-Depth Security:** Strict Postgres RLS + column-level privilege revocation on encrypted tokens, AES-256-GCM encryption with key rotation support, HMAC user-bound OAuth CSRF state, DNS-pinned SSRF protection, CSP/security headers, and distributed Postgres rate limiting.
- **Remote MCP Server (AI Integrations):** Connect Antigravity, Claude, ChatGPT, Codex, Cursor, Gemini CLI, or custom agents over Streamable HTTP (`/api/mcp`, **30 tools**, **4 resources**, **3 prompts**) with scoped SHA-256 Bearer tokens (`sh_mcp_...`), **OAuth 2.1 + PKCE (`S256`) discovery** (`/.well-known/oauth-protected-resource`, `/oauth/mcp-consent`), real channel-level insights & YouTube audience retention (`yt-analytics.readonly`, `read_insights`, `instagram_manage_insights`), `/upload?draft=<id>` deep-link handoff, and an optional zero-dependency local `stdio` bridge (`packages/social-hub-mcp-stdio/`). See **[docs/MCP_INTEGRATION.md](./docs/MCP_INTEGRATION.md)**.

---

## Architecture Snapshot

```text
Browser (React 19, Tailwind, PWA + Service Worker, Direct Resumable Uploader)
  │
  ├──► Edge Middleware (src/middleware.ts) ── Fail-closed Auth, Approval & Admin Guard
  ├──► Next.js App Router & Server Actions  ── Workspace Pages, /admin, Settings/Delete Account, Legal & OG Previews
  ├──► Next.js API Route Handlers           ── OAuth, YouTube Playlists, Upload Init/Verify/Proxy, SSRF Probe, Avatars
  │
  ├──► Direct Client Uploads ──────────────► YouTube Data API v3 | Meta rupload | Supabase Storage (private)
  └──► Supabase Postgres + pg_cron/pg_net  ──► Every 1m Instagram Worker Dispatch & Daily Storage Cleanup
```

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework & UI** | Next.js 15 (`App Router`), React 19, TypeScript 5, Tailwind CSS 3, Lucide Icons, `cmdk`, `motion`, `react-hot-toast` |
| **Backend & Database** | Supabase Auth, PostgreSQL (RLS, column grants, triggers, `check_rate_limit` RPC), Supabase Storage (`scheduled-videos`), `pg_cron`, `pg_net`, Supabase Vault |
| **AI Generation** | `@google/genai` (Interactions API JSON Schema, model fallback chain starting with `gemini-4-hydrogen`) |
| **Social Integrations** | YouTube Data API v3, Meta Graph API v21.0 (Facebook Pages & Instagram Professional Reels) |
| **Validation & Security** | Zod v4, Node `crypto` (AES-256-GCM & HMAC-SHA256), `dns/promises` + pinned `https.request` SSRF protection |

---

## Quick Start

### 1. Clone & Install
```powershell
git clone https://github.com/nil-frontend/Social-Hub.git
cd Social-Hub
npm install
```

### 2. Configure Environment
Copy [.env.example](.env.example) to `.env.local` and fill in your credentials:
```powershell
Copy-Item .env.example .env.local
```
Generate secrets for `CRON_SECRET` and `TOKEN_ENCRYPTION_KEY`:
```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Refer to [.env.example](.env.example) for required variables including `ADMIN_EMAILS` (comma-separated Super Admin emails for `/admin`), optional Grievance Officer overrides (`NEXT_PUBLIC_GRIEVANCE_OFFICER_NAME`, `NEXT_PUBLIC_GRIEVANCE_EMAIL`), and the platform setup guides in `docs/setup-guides/` for Google Cloud, Facebook, Instagram, Meta, and Gemini keys.

### 3. Provision Supabase Database (Production Replica)
Run the complete verified production SQL script in your Supabase project's **SQL Editor**:
- **[docs/database/full_production_schema.sql](./docs/database/full_production_schema.sql)**

Then add the two required **Supabase Vault** secrets (so `pg_cron` workers can authenticate):
```sql
SELECT vault.create_secret('<YOUR_CRON_SECRET>', 'cron_secret');
SELECT vault.create_secret('https://your-production-domain.com', 'app_base_url');
```
*(Recommended)* Enable **Leaked Password Protection** in **Supabase Dashboard → Authentication → Settings**, and add `https://<your-production-domain>/auth/callback` + `http://localhost:3000/auth/callback` under **Authentication → URL Configuration → Redirect URLs** (required for Google OAuth and Forgot Password email links).

### 4. Run Locally & Verify
```powershell
npm run dev
# Verification:
npx tsc --noEmit
npm run lint
npm run build
```

---

## Repository Structure

```text
Social-Hub/
├── docs/
│   ├── OVERVIEW.md                        # Product summary & platform capabilities matrix
│   ├── ARCHITECTURE.md                    # Pipelines, routing & module map
│   ├── FEATURES.md                        # Detailed feature & preflight specifications
│   ├── DATABASE.md                        # ER schema, RLS policies, grants, Storage & cron
│   ├── USER_FLOWS.md                      # Mermaid diagrams for all core journeys
│   ├── DESIGN_AND_UI_UX.md                # Crisp Studio design tokens & UI primitives
│   ├── SECURITY.md                        # Threat boundaries, SSRF, crypto & rate limits
│   ├── MAINTENANCE_AND_AI_GUIDE.md        # Runbook & mandatory AI coding invariants
│   ├── database/
│   │   └── full_production_schema.sql     # Complete verified production DB replica script
│   └── setup-guides/
│       ├── GOOGLE_CLOUD_SETUP_GUIDE.md    # YouTube OAuth setup
│       ├── FACEBOOK_SETUP_GUIDE.md        # Facebook Pages OAuth setup
│       ├── INSTAGRAM_SETUP_GUIDE.md       # Instagram Professional setup
│       ├── META_GRAPH_API_SETUP_GUIDE.md  # Unified Meta API setup
│       └── GEMINI_API_SETUP_GUIDE.md      # Gemini AI key setup
├── packages/social-hub-mcp-stdio/         # Optional zero-dependency local stdio MCP bridge
├── public/                                # PWA Service Worker (sw.js), offline.html, offline.js, icons & logo
├── supabase/migrations/                   # Incremental versioned SQL migrations (through 20261226000000)
├── tests/                                 # MCP security & regression tests (`node --test tests/mcp-security.test.mjs`)
├── src/
│   ├── middleware.ts                      # Fail-closed Edge session, approval-window & admin guard
│   ├── app/                               # Pages (/login, /reset-password, /upload, /admin, /settings, OG/Twitter images, legal), Actions & APIs
│   ├── components/                        # UI primitives, Admin, Channels, Upload/Batch/Drafts, Calendar, Analytics, Settings, PWA
│   ├── lib/                               # Crypto, Rate Limit, Security, OAuth, Uploaders, Playlist Cache, AI, Legal, Utils
│   └── types/                             # TypeScript DB, Calendar & Analytics contracts
├── next.config.ts                         # CSP & security headers + remote avatar patterns
├── tailwind.config.ts                     # Crisp Studio monochrome color/typography/radius tokens
└── package.json                           # Scripts & dependencies
```

---

## Documentation Directory

- **New Developer / AI Agent?** Start with [docs/OVERVIEW.md](./docs/OVERVIEW.md) → [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) → [docs/MAINTENANCE_AND_AI_GUIDE.md](./docs/MAINTENANCE_AND_AI_GUIDE.md).
- **Recreating the Database?** Use [docs/database/full_production_schema.sql](./docs/database/full_production_schema.sql) paired with [docs/DATABASE.md](./docs/DATABASE.md).
- **Security & Auditing?** See [docs/SECURITY.md](./docs/SECURITY.md).
- **Design & Components?** See [docs/DESIGN_AND_UI_UX.md](./docs/DESIGN_AND_UI_UX.md).
