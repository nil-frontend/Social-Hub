# Social-Hub Overview

**Social-Hub** is a full-stack multi-account video distribution, AI metadata generation, and cross-platform scheduling platform built with **Next.js 15 App Router**, **TypeScript**, **Supabase** (Auth, PostgreSQL, Row Level Security, Storage, `pg_cron`, `pg_net`, Vault), and the **Google Gemini API**.

---

## Core Value Proposition

Creators and social media managers managing multiple YouTube channels, Facebook Pages, and Instagram Professional accounts normally upload the same short/long video repeatedly, rewrite titles/tags per platform, and manually juggle release times. Social-Hub unifies that entire workflow inside one workspace:

1. **Connect Multiple Channels Safely & Onboarding** — Isolated OAuth 2.0 flows for YouTube (`GOOGLE_CLIENT_ID`), Facebook Pages (`FACEBOOK_APP_ID`), Instagram Professional accounts (`INSTAGRAM_APP_ID` / `INSTAGRAM_CONFIG_ID`), and legacy combined Meta (`META_APP_ID`), with AES-256-GCM encrypted token storage, automatic token refresh, self-healing avatar refresh proxy (`/api/channels/[channelId]/refresh-avatar`), and admin-tracked **Instagram & Facebook Tester Verification Queues** (`instagram_tester_requests`, `facebook_tester_requests`).
2. **Direct-to-Platform Uploads & YouTube Playlists** — Video files stream directly from the browser to Google/Meta endpoints up to 1 GB with live speed telemetry, an **8-second immediate publish grace countdown**, and automatic **YouTube Playlist** insertion (`GET /api/youtube/playlists`, `POST /api/youtube/playlists/add-video`, shared `playlist-cache.ts`) for both instant and scheduled uploads.
3. **Single Studio, 15-Video Batch Queue & Unified Drafts** — Both studios default privacy to **Public (on release)** and support comma-separated tag pasting & one-click **Copy Tags**. Batch Queue includes interactive **Video Preview** modal (`BatchVideoPreviewModal`), **instant stagger recalculation** across non-custom items, bulk title paste, reusable `localStorage` presets, and unified single/batch **Saved Drafts** (`draft_type='batch'`, auto file matching via `matchFilesToBatchDraftItems`).
4. **AI Metadata Studio (BYOK + 40*/50* Error Guidance)** — Structured JSON metadata generation (viral/educational/storytelling titles, hook, timestamps, SEO tags under YouTube's 500-char limit, platform hashtags) via `@google/genai` Interactions API using either the creator's personal Gemini key configured in **Settings** or an optional server-side `GEMINI_API_KEY`, surfacing a Settings shortcut when upstream `40*`/`50*` errors occur.
5. **Automated Background Instagram Scheduling** — Native future scheduling on YouTube (`status.publishAt`) and Facebook (`scheduled_publish_time` 10 min – 30 days), plus a **Supabase Storage / Hosted HTTPS URL + `pg_cron` → `pg_net` → Next.js Worker** pipeline for scheduled Instagram Reels.
6. **Calendar, Analytics, Publish History & Admin Approval Gate** — Unified timeline calendar with live YouTube/Facebook reschedule & cancellation sync, live-vs-scheduled parity across Dashboard (`5`-item preview) & paginated History (`20/page`), cross-platform performance metrics with a paginated Content Leaderboard (`15/page`), one-click retry for failed scheduled Instagram uploads, and a paginated `/admin` approval & date-window access console.
7. **Installable PWA, Password Recovery, Danger Zone & Legal Compliance** — Offline-aware app shell (`manifest.ts`, `sw.js`, `offline.html`, `PwaProvider`), Forgot Password email recovery flow (`/login?mode=forgot` → `/auth/callback` → `/reset-password`), permanent **Danger Zone** account deletion (`/settings`), full **OpenGraph / Twitter / WhatsApp / Telegram** social link previews, and Indian legal compliance pages (`/privacy`, `/terms`, `/grievance`, `/data-deletion`, `/cookies`).

---

## Platform Capabilities Matrix

| Capability | YouTube | Facebook Pages | Instagram Professional |
| :--- | :--- | :--- | :--- |
| **Multiple Accounts per User** | Yes | Yes (Pages) | Yes (Business / Creator) |
| **Token Lifecycle** | Short-lived access + encrypted refresh token (auto-refreshed 5 min before expiry) | Long-lived Page token (auto-deactivated on Graph error `190`) | Page / IG SUAT token (auto-deactivated on Graph error `190`) |
| **Playlists & Add-Video** | Fetches `mine=true` playlists (`GET /api/youtube/playlists`) & inserts uploaded/scheduled videos (`POST /api/youtube/playlists/add-video`) | — | — |
| **Onboarding & Avatar Refresh** | Self-healing avatar refresh proxy (`POST /api/channels/[channelId]/refresh-avatar`) | Admin-tracked **Facebook Tester Queue** + self-healing avatar refresh proxy | Admin-tracked **Instagram Tester Queue** + self-healing avatar refresh |
| **Immediate Publish Upload** | Browser → Google Resumable Upload (`PUT`) | Browser 4 MB chunks → Next.js proxy → Graph API `start`/`transfer`/`finish` | Container `create` → Browser `rupload.facebook.com` → poll `FINISHED` → `media_publish` |
| **Custom Thumbnail** | Yes (`POST /api/youtube/thumbnail/set`, max 2 MB JPG/PNG/WebP) | — | — |
| **Scheduled Release** | Native (`privacyStatus: "private"` + `publishAt`) | Native (`published: false` + `scheduled_publish_time`, **10 min to 30 days** ahead) | Background queue via private Supabase Storage (`<= 50 MB` Free cap) **or** validated HTTPS `hosted_video_url` (`> 50 MB` up to `1 GB`) + `pg_cron` (`* * * * *`) |
| **Calendar Reschedule Sync** | Updates live video `publishAt` via YouTube Data API v3 | Updates `scheduled_publish_time` via Meta Graph API | Updates `scheduled_publish_at` in `public.publish_tasks` |
| **Calendar Cancel Sync** | Deletes unreleased future video on YouTube + marks `cancelled` | Deletes unreleased future video on Facebook + marks `cancelled` | Marks `cancelled` + cleans up temp Storage object |
| **Analytics Metrics** | Real Views, Likes, Comments, durations, channel stats + YouTube Analytics v2 watch time, retention curve & net subs (`yt-analytics.readonly`) + recent uploads | Real Likes, Comments, Views, avg/total watch time & retention (`video_insights`), plus Page `page_media_view`, `page_post_engagements` & de-duplicated `page_total_media_view_unique` (`read_insights`) | Real Likes, Comments, Views, Reach, Saved, Shares, `total_interactions`, avg/total watch time & 30d account insights (`instagram_manage_insights`; no retention curve in Graph API) |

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
