# System Architecture

Social-Hub uses **Next.js 15 App Router** on Vercel/Node paired with **Supabase** for authentication, Postgres storage, object storage, and cron-driven worker invocation.

---

## 1. High-Level Topology

```mermaid
flowchart TB
    Browser["Browser Client (React 19 + Tailwind CSS)"]
    MW["Edge Middleware (src/middleware.ts)"]
    NextRSC["Next.js App Router (RSC Pages & Server Actions)"]
    NextAPI["Next.js Route Handlers (/api/*)"]
    SupaAuth["Supabase Auth (Email/Password + Google OAuth)"]
    SupaDB[("Supabase Postgres\nRLS + Column Grants + check_rate_limit")]
    SupaStorage["Supabase Storage (scheduled-videos private bucket)"]
    Cron["pg_cron + pg_net + Vault\n(every 1 min & daily 03:30 UTC)"]

    YT["YouTube Data API v3"]
    Meta["Meta Graph API v21.0 + rupload"]
    Gemini["Google Gemini Interactions API"]

    Browser -->|"HTTPS + Cookie Session"| MW
    MW --> NextRSC
    MW --> NextAPI
    Browser -->|"Server Actions"| NextRSC
    Browser -->|"Resumable PUT"| YT
    Browser -->|"Resumable Binary PUT"| Meta
    Browser -->|"Signed Upload URL"| SupaStorage

    NextRSC <--> SupaAuth
    NextRSC <--> SupaDB
    NextRSC -->|"BYOK AES-GCM Key"| Gemini

    NextAPI <--> SupaDB
    NextAPI <--> SupaStorage
    NextAPI <--> YT
    NextAPI <--> Meta

    Cron -->|"POST + Bearer CRON_SECRET"| NextAPI
```

---

## 2. Three Upload & Scheduling Pipelines

### A. YouTube Upload Pipeline (Direct Resumable)
1. Client creates tasks via `createPublishTasks()` ([tasks.ts](../src/app/actions/tasks.ts)).
2. Client calls `POST /api/youtube/upload/initiate` → Next.js decrypts the user's YouTube token via `getValidAccessToken(socialAccountId, user.id)` (refreshing with Google OAuth if expiring within 5 minutes), initiates a resumable session on `www.googleapis.com/upload/youtube/v3/videos`, and returns the `Location` `uploadUrl`.
3. Browser `ResumableUploader` streams the file directly to Google (`PUT` chunks with `Content-Range`).
4. Client verifies completion via `POST /api/youtube/upload/verify` (strictly allowlisted to `www.googleapis.com` / `upload.youtube.com`), optionally attaches a custom thumbnail (`<= 2 MB`) via `POST /api/youtube/thumbnail/set`, and optionally inserts the video into a selected YouTube playlist via `POST /api/youtube/playlists/add-video` (non-fatal warning if playlist assignment fails after upload).
5. Future schedules set `status.privacyStatus = "private"` and `status.publishAt = <ISO>`, marking `publish_tasks.status = "scheduled"` while displaying `Public (on release)` in UI.

### B. Facebook Pages Upload Pipeline (Chunked Proxy)
1. Browser reads chunks and calls `POST /api/meta/facebook/upload/initiate` (`upload_phase=start`).
2. `facebook-uploader.ts` streams chunks (`<= 10 MB` cap in proxy) to `POST /api/meta/facebook/upload/transfer` (`upload_phase=transfer`), which forwards binary `FormData` to `graph.facebook.com/v21.0/{pageId}/videos`.
3. Client calls `POST /api/meta/facebook/upload/finish` (`upload_phase=finish`), setting `published: false` + `scheduled_publish_time` when scheduled (enforced between 10 minutes and 30 days ahead via `validateFacebookScheduleWindow`).

### C. Instagram Reels Upload Pipelines (Immediate vs. Background Scheduled)
Instagram Graph API does **not** support native future timestamps on media containers. Social-Hub therefore branches automatically inside [dispatcher.ts](../src/lib/youtube/dispatcher.ts):

- **Immediate Publish (`scheduledPublishAt === null`):**
  1. `POST /api/meta/instagram/upload/initiate` creates a `REELS` container with `upload_type=resumable`.
  2. Browser uploads directly to `rupload.facebook.com` with `Offset` and `File_size` headers.
  3. Client polls `POST /api/meta/instagram/upload/status` until `status_code === "FINISHED"`.
  4. Client calls `POST /api/meta/instagram/upload/publish` (`media_publish`).

- **Future Scheduled Publish (`scheduledPublishAt !== null`):**
  1. **Source Selection:**
     - **Files `<= 50 MB` (`SUPABASE_FREE_FILE_LIMIT_BYTES`):** Browser requests a signed URL from `POST /api/storage/scheduled-upload/sign` (max 25 active queued storage files/user) and uploads to `scheduled-videos/{userId}/{draftId}/{timestamp}-{rand}.{ext}`.
     - **Files `> 50 MB` (or manual URL override):** Creator enters an HTTPS link (Google Drive share URL, Dropbox link, or direct MP4 CDN URL), validated against SSRF & reachability via `POST /api/storage/validate-url`.
  2. Browser calls `POST /api/meta/instagram/schedule` to save `storage_path` or `hosted_video_url`, `caption`, and `scheduled_publish_at` on `publish_tasks` (`status = 'scheduled'`).
  3. Every minute, Postgres `pg_cron` (`social-hub-instagram-dispatcher`) runs `dispatch_due_instagram_jobs()`, calling `/api/workers/instagram/initiate` and `/api/workers/instagram/publish` with `Authorization: Bearer <cron_secret>` via `pg_net`.
  4. Job A generates a 1-hour Storage signed URL (or re-validates `hosted_video_url` DNS) and creates an Instagram `video_url` container via `parseMetaErrorDetails()`. Transient failures (e.g., Meta `code === 2`, `is_transient === true`, HTTP 5xx/429, or network timeouts) automatically re-queue `status = 'scheduled'` up to **4 times** with exponential backoff (`+1m`, `+2m`, `+4m`, `+8m`), persisting sanitized `error_code`, `error_stage: 'ig_initiate'`, and `error_details` while keeping media intact. Permanent errors or exhausted retries mark `status = 'failed'`; success stores `container_id` and clears prior error fields.
  5. Job B polls encoding status (`+30s` backoff up to 10 retries) and calls `media_publish` once `FINISHED`, persists structured diagnostics on failure, and clears error columns + calls `cleanupStorageIfUnused()` on completion.
  6. Daily at `03:30 UTC`, `social-hub-storage-cleanup` invokes `POST /api/workers/storage/cleanup` to delete >7-day completed task media and >2-hour unreferenced orphan uploads.

---

## 3. Gemini AI Content Engine Architecture

Located in [gemini-client.ts](../src/lib/ai/gemini-client.ts) and [user-api-key.ts](../src/lib/ai/user-api-key.ts):
- **BYOK Resolution:** `resolveGeminiApiKeyWithSource(userId)` queries `profiles.gemini_api_key_encrypted` via `createAdminClient()`, decrypts via AES-256-GCM, and falls back to `process.env.GEMINI_API_KEY` **only** if the user has not stored a personal key (if decryption of a stored key fails, it throws an actionable error rather than silently billing the shared key).
- **40*/50* Fallback UX:** `formatGeminiErrorForUser()` detects upstream HTTP `40*`/`50*` errors and returns `{ suggestSettingsKey: true }` so Upload, AI Modal, and Batch views display a one-click shortcut to **Settings** to save a personal key.
- **Interactions API + JSON Schema:** All generation and live key checks use `@google/genai` `ai.interactions.create(...)` with `response_format` JSON schema constraints and a 25-second timeout (`12s` for Settings key verification).
- **Model Fallback Chain (`GEMINI_MODEL_CHAIN`):**
  1. `gemini-4-hydrogen` (Primary)
  2. `gemini-3.5-flash-lite`
  3. `gemini-3.6-flash`
  4. `gemini-3-flash-preview`
  5. `gemini-3.1-flash-lite`
  Auth errors (`401`/`403`/invalid key), bad requests (`400`), and JSON parse errors (`SyntaxError`) fail immediately instead of burning fallback quota.

---

## 4. Complete Application Map

### App Router Pages (`src/app/**/page.tsx`)
| Route | Auth | Purpose |
| :--- | :--- | :--- |
| `/` | Public | Product landing page ([page.tsx](../src/app/page.tsx)) + OG/Twitter link preview cards |
| `/login` | Public (approved users redirect to `/dashboard`) | Email/password Sign-In, Sign-Up (DPDP consent), **Forgot Password** email request (`?mode=forgot`), and Google OAuth ([login/page.tsx](../src/app/login/page.tsx)) |
| `/auth/callback` | Public Auth / OAuth Exchange | Supabase PKCE `code` & OTP `token_hash` verification, verified-email check, recovery proof cookie minting & safe redirect |
| `/reset-password` | Authenticated (Recovery Proof) | Password reset completion form guarded by one-time `sh_pw_recovery` HMAC proof cookie ([reset-password/page.tsx](../src/app/reset-password/page.tsx)) |
| `/account-status` | Authenticated (Pending/Restricted) | Shows verification/approval/window restriction state & Sign Out |
| `/privacy`, `/terms`, `/grievance`, `/data-deletion`, `/cookies` | Public | Indian DPDP Act 2023, IT Rules 2021, Meta/Google API & storage compliance pages |
| `/dashboard` | Protected (Approved) | Workspace metrics, IG/FB tester notices, connected channel summary & recent tasks |
| `/upload` | Protected (Approved) | Single Studio, 15-video Batch Queue, paginated Saved Drafts (`12/page`), YouTube playlists with tab-switch error retry |
| `/calendar` | Protected (Approved) | Monthly schedule grid with live reschedule/cancel sync |
| `/channels` | Protected (Approved) | Connect/pause/disconnect (`ConfirmModal`) channels, self-healing avatars & IG/FB tester queues |
| `/analytics` | Protected (Approved) | Cross-platform engagement KPIs, timelines & paginated Content Leaderboard (`15/page`) |
| `/history` | Protected (Approved) | Server-paginated task log (`20/page`, `?page=`) with **All Activity \| Bulk Scheduled** switcher, status badges, structured error hints, **Report Error** shortcut & scheduled IG retry |
| `/history/batches` | Protected (Approved) | Bulk Scheduled Uploads manager with status filters (`All`, `Active / Scheduled`, `Completed Live`, `Has Failed`), expandable previews & guarded **Delete Batch** (non-live scheduled only) |
| `/history/batches/[batchId]` | Protected (Approved) | Full batch editor for unposted videos: title, description, tags, YouTube custom thumbnail (`/api/youtube/thumbnail/set`), auto-stagger rescheduler, live/failed/processing locks & error diagnostics |
| `/feedback` | Protected (Approved) | Unified **Bug Report** (pre-filled & editable from failed drops) & **Feature Request** submission portal + status tracker |
| `/settings` | Protected (Approved) | Display name, password change/reset email, BYOK Gemini key, Danger Zone account delete & PWA card |
| `/admin` | Protected (Super Admin) | Paginated (`20/page`) user approval/date-window console, IG & FB tester queues, **Errors & Reports** triage tab & audit logs |

### API Routes (`src/app/api/**/route.ts`)
| Route | Method | Auth / Rate Limit | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/auth/youtube/connect` & `callback` | `GET` | Approved user + HMAC state + `OAUTH_*` | YouTube OAuth 2.0 connection |
| `/api/auth/facebook/connect` & `callback` | `GET` | Approved user + HMAC state + `OAUTH_*` | Dedicated Facebook Pages OAuth |
| `/api/auth/instagram/connect` & `callback` | `GET` | Approved user + HMAC state + `OAUTH_*` | Dedicated Instagram Professional OAuth (8-tier + tester sync) |
| `/api/auth/meta/connect` & `callback` | `GET` | Approved user + HMAC state + `OAUTH_*` | Combined Meta Pages + Instagram OAuth |
| `/api/channels/[channelId]/refresh-avatar` | `POST` | Approved user + `AVATAR_REFRESH` | Self-healing avatar URL refresh from Google/Meta Graph |
| `/api/youtube/playlists` | `GET` | Approved user + `YOUTUBE_PLAYLISTS_READ` | Fetches channel playlists (`mine=true`, up to 200 items) |
| `/api/youtube/playlists/add-video` | `POST` | Approved user + `UPLOAD_PROXY` | Inserts uploaded/scheduled video into selected playlist |
| `/api/youtube/upload/initiate` | `POST` | Approved user + `UPLOAD_INIT` | Creates Google resumable upload URI |
| `/api/youtube/upload/verify` | `POST` | Approved user + `UPLOAD_PROXY` | Verifies completion on allowlisted Google URL & updates task |
| `/api/youtube/thumbnail/set` | `POST` | Approved user + `UPLOAD_PROXY` | Uploads `<= 2 MB` custom thumbnail to YouTube |
| `/api/meta/facebook/upload/initiate` | `POST` | Approved user + `UPLOAD_INIT` | Starts Facebook resumable upload session |
| `/api/meta/facebook/upload/transfer` | `POST` | Approved user + `UPLOAD_PROXY` | Proxies `<= 10 MB` video chunks to Graph API |
| `/api/meta/facebook/upload/finish` | `POST` | Approved user + `UPLOAD_INIT` | Finalizes & optionally schedules Facebook video |
| `/api/meta/instagram/upload/initiate` | `POST` | Approved user + `UPLOAD_INIT` | Creates immediate `REELS` resumable container |
| `/api/meta/instagram/upload/status` | `POST` | Approved user + `UPLOAD_PROXY` | Polls Graph API container encoding status |
| `/api/meta/instagram/upload/publish` | `POST` | Approved user + `UPLOAD_INIT` | Calls `media_publish` and marks task `published` |
| `/api/meta/instagram/schedule` | `POST` | Approved user + `DRAFT_MUTATION` | Validates storage path or DNS-checked HTTPS URL & queues Reel |
| `/api/storage/scheduled-upload/sign` | `POST` | Approved user + `STORAGE_SIGN` | Mints signed upload URL (`<= 25` queued storage files/user) |
| `/api/storage/validate-url` | `POST` | Approved user + `URL_VALIDATE` | SSRF-hardened DNS-pinned probe of Drive/Dropbox/direct MP4 URLs |
| `/api/workers/instagram/initiate` | `POST` | Timing-safe `CRON_SECRET` | Job A: claims due tasks & initiates Instagram `video_url` containers |
| `/api/workers/instagram/publish` | `POST` | Timing-safe `CRON_SECRET` | Job B: polls encoding & runs `media_publish` + cleans storage |
| `/api/workers/storage/cleanup` | `POST` | Timing-safe `CRON_SECRET` | Fail-closed purge of expired task files & >2h orphaned objects |
| `/api/mcp` | `POST` | Bearer `sh_mcp_...` | Streamable HTTP MCP server (**30 tools**, **4 resources**, **3 prompts**) |
| `/api/mcp/upload-sign` | `POST` | Bearer (`mcp:publish`) | Signed upload URL for optional local `stdio` bridge (`<= 25` files/user) |
| `/.well-known/oauth-protected-resource` | `GET` | Public | RFC 9728 Protected Resource Metadata (aliased at `.../api/mcp`) |
| `/.well-known/oauth-authorization-server` | `GET` | Public | RFC 8414 OAuth 2.1 Authorization Server Metadata |
| `/api/oauth/mcp/register` | `POST` | Public (IP rate-limited) | RFC 7591 dynamic public client registration (`PKCE S256`) |
| `/api/oauth/mcp/token` | `POST` | Auth code + PKCE `S256` | Single-use code exchange issuing hashed `sh_mcp_...` tokens |

### Server Actions (`src/app/actions/*.ts`)
- [auth.ts](../src/app/actions/auth.ts): `getCurrentUser` (`React.cache`), `signIn`, `signUp`, `requestPasswordReset`, `completePasswordReset`, `signInWithGoogle`, `signOut`.
- [admin.ts](../src/app/actions/admin.ts): `getAdminDashboardDataAction`, `updateUserApprovalAction`, `updateUserAccessWindowAction`, `updateInstagramTesterRequestAction`, `updateFacebookTesterRequestAction`, `updateUserRoleAction`, `updateErrorReportStatusAction`.
- [error-reports.ts](../src/app/actions/error-reports.ts): `submitErrorReportAction`, `getMyErrorReportsAction`, `getTaskPrefillForReportAction`.
- [instagram-requests.ts](../src/app/actions/instagram-requests.ts): `getMyInstagramTesterRequestsAction`, `submitInstagramTesterRequestAction`, `cancelInstagramTesterRequestAction`.
- [facebook-requests.ts](../src/app/actions/facebook-requests.ts): `getMyFacebookTesterRequestsAction`, `submitFacebookTesterRequestAction`, `cancelFacebookTesterRequestAction`.
- [channels.ts](../src/app/actions/channels.ts): `getConnectedChannels`, `disconnectChannel`, `toggleChannelActive`.
- [drafts.ts](../src/app/actions/drafts.ts): `saveVideoDraft`, `saveBatchDraft`, `getVideoDrafts` (filters out already-dispatched rows), `deleteVideoDraft`.
- [batch.ts](../src/app/actions/batch.ts): `saveBatchVideoDrafts`, `cancelBatchDraftsAction` (max 15 items/request).
- [batch-scheduled.ts](../src/app/actions/batch-scheduled.ts): `getScheduledBatchesAction`, `getScheduledBatchByKeyAction`, `updateScheduledVideoMetadataAction`, `rescheduleBatchItemsAction`, `cancelBatchItemAction`, `deleteBatchAction` (non-live scheduled-only + `"delete"` confirmation + worker-claim concurrency guard).
- [tasks.ts](../src/app/actions/tasks.ts): `createPublishTasks`, `updatePublishTask`, `getPublishHistory` (limit default `50`), `getPublishHistoryPage` (server-side `.range()` + exact count), `getPublishStats`, `retryScheduledTaskAction`.
- [calendar.ts](../src/app/actions/calendar.ts): `getScheduledDrops`, `rescheduleDropAction`, `cancelScheduledDropAction`, `clearUnqueuedTargetDraftsAction`.
- [analytics.ts](../src/app/actions/analytics.ts): `getCrossPlatformAnalyticsAction` (resolves immediate + past-due native YouTube/Facebook schedules via `resolveEffectiveTaskStatus`, up to 100 recent live tasks with batched platform stats & real Insights lookup).
- [ai.ts](../src/app/actions/ai.ts): `generateVideoMetadataAction`, `regenerateTitlesAction`, `regenerateTagsAction`, `generateBatchMetadataAction`.
- [settings.ts](../src/app/actions/settings.ts): `getUserSettingsData`, `updateDisplayNameAction`, `updatePasswordAction`, `sendPasswordResetEmailAction`, `saveAndVerifyGeminiKeyAction`, `removeGeminiKeyAction`, `deleteOwnAccountAction`.

### PWA & Offline Architecture
- [manifest.ts](../src/app/manifest.ts) & [public/sw.js](../public/sw.js) (`social-hub-shell-v3`): installable desktop/mobile PWA with `/offline.html` fallback for offline navigation; skips `/_next/static/*` cache on `localhost`/`127.0.0.1` dev servers and never caches `/api/`, `/auth/`, `_rsc`, or authenticated HTML pages.
- [pwa-provider.tsx](../src/components/providers/pwa-provider.tsx): Tracks live `navigator.onLine` / `offline` events for real-time offline banners, purges legacy `v1` caches, and surfaces `InstallAppButton`.
