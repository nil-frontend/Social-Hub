# Social-Hub Overview

**Social-Hub** is a full-stack multi-account video distribution, AI metadata generation, and cross-platform scheduling platform built with **Next.js 15 App Router**, **TypeScript**, **Supabase** (Auth, PostgreSQL, Row Level Security, Storage, `pg_cron`, `pg_net`, Vault), and the **Google Gemini API**.

---

## Core Value Proposition

Creators and social media managers managing multiple YouTube channels, Facebook Pages, and Instagram Professional accounts normally upload the same short/long video repeatedly, rewrite titles/tags per platform, and manually juggle release times. Social-Hub unifies that entire workflow inside one workspace:

1. **Connect Multiple Channels Safely** — Isolated OAuth 2.0 flows for YouTube (`GOOGLE_CLIENT_ID`), Facebook Pages (`FACEBOOK_APP_ID`), Instagram Professional accounts (`INSTAGRAM_APP_ID` / `INSTAGRAM_CONFIG_ID`), and legacy combined Meta (`META_APP_ID`), with AES-256-GCM encrypted token storage and automatic token refresh.
2. **Direct-to-Platform Resumable Uploads** — Video files stream directly from the browser to Google/Meta endpoints (avoiding serverless body limits up to 1 GB / YouTube resumable limits) with live byte-speed progress bars.
3. **Single Studio & Batch Queue (up to 15 Videos)** — Single video upload or drag-and-drop multi-video queue with staggered presets (`4h`, `8h`, `12h`, `24h`, `48h`, `weekly`), bulk title paste, reusable `localStorage` metadata templates, and `{{title}}`, `{{hook}}`, `{{index}}`, `{{date}}`, `{{filename}}` interpolation.
4. **AI Metadata Studio (BYOK + Fallback)** — Structured JSON metadata generation (viral/educational/storytelling titles, hook, timestamps, SEO tags under YouTube's 500-char limit, platform hashtags) via `@google/genai` Interactions API using either the creator's personal Gemini key configured in **Settings** or an optional server-side `GEMINI_API_KEY`.
5. **Automated Background Instagram Scheduling** — Native future scheduling on YouTube (`status.publishAt`) and Facebook (`scheduled_publish_time` 10 min – 30 days), plus a **Supabase Storage / Hosted HTTPS URL + `pg_cron` → `pg_net` → Next.js Worker** pipeline for scheduled Instagram Reels.
6. **Calendar, Analytics & Publish History** — Unified timeline calendar with live YouTube/Facebook reschedule & cancellation sync, live cross-platform performance metrics, and one-click retry for failed scheduled Instagram uploads.

---

## Platform Capabilities Matrix

| Capability | YouTube | Facebook Pages | Instagram Professional |
| :--- | :--- | :--- | :--- |
| **Multiple Accounts per User** | Yes | Yes (Pages) | Yes (Business / Creator) |
| **Token Lifecycle** | Short-lived access + encrypted refresh token (auto-refreshed 5 min before expiry) | Long-lived Page token (auto-deactivated on Graph error `190`) | Page / IG SUAT token (auto-deactivated on Graph error `190`) |
| **Immediate Publish Upload** | Browser → Google Resumable Upload (`PUT`) | Browser 4 MB chunks → Next.js proxy → Graph API `start`/`transfer`/`finish` | Container `create` → Browser `rupload.facebook.com` → poll `FINISHED` → `media_publish` |
| **Custom Thumbnail** | Yes (`POST /api/youtube/thumbnail/set`, max 2 MB JPG/PNG/WebP) | — | — |
| **Scheduled Release** | Native (`privacyStatus: "private"` + `publishAt`) | Native (`published: false` + `scheduled_publish_time`, **10 min to 30 days** ahead) | Background queue via private Supabase Storage (`<= 50 MB` Free cap) **or** validated HTTPS `hosted_video_url` (`> 50 MB` up to `1 GB`) + `pg_cron` (`* * * * *`) |
| **Calendar Reschedule Sync** | Updates live video `publishAt` via YouTube Data API v3 | Updates `scheduled_publish_time` via Meta Graph API | Updates `scheduled_publish_at` in `public.publish_tasks` |
| **Calendar Cancel Sync** | Deletes unreleased future video on YouTube + marks `cancelled` | Deletes unreleased future video on Facebook + marks `cancelled` | Marks `cancelled` + cleans up temp Storage object |
| **Analytics Metrics** | Views, Likes, Comments (batched 50 IDs/call) | Views, Likes, Comments | Likes, Comments, estimated views |

---

## Documentation Index

| Document | Scope |
| :--- | :--- |
| [README.md](../README.md) | Quickstart, stack, scripts, setup links, and repository overview |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | System topology, upload & cron pipelines, modules, and routing |
| [FEATURES.md](./FEATURES.md) | Feature specifications, preflight validation, AI models, and limits |
| [DATABASE.md](./DATABASE.md) | ER schema, RLS policies, column grants, Storage, and cron setup |
| [full_production_schema.sql](./database/full_production_schema.sql) | Complete idempotent SQL script to recreate the production database |
| [USER_FLOWS.md](./USER_FLOWS.md) | End-to-end Mermaid sequences for auth, OAuth, uploads, cron, and settings |
| [DESIGN_AND_UI_UX.md](./DESIGN_AND_UI_UX.md) | Visual tokens, layout shells, component primitives, and UX patterns |
| [SECURITY.md](./SECURITY.md) | Threat boundaries, encryption, SSRF/DNS pinning, rate limits, and hardening |
| [MAINTENANCE_AND_AI_GUIDE.md](./MAINTENANCE_AND_AI_GUIDE.md) | Developer runbook, deployment checklist, troubleshooting, and AI coding invariants |
