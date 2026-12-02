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
4. Client verifies completion via `POST /api/youtube/upload/verify` (strictly allowlisted to `www.googleapis.com` / `upload.youtube.com`) and optionally attaches a custom thumbnail (`<= 2 MB`) via `POST /api/youtube/thumbnail/set`.
5. Future schedules set `status.privacyStatus = "private"` and `status.publishAt = <ISO>`, marking `publish_tasks.status = "scheduled"`.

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
  4. Job A generates a 1-hour Storage signed URL (or re-validates `hosted_video_url` DNS) and creates an Instagram `video_url` container, storing `container_id`.
  5. Job B polls encoding status (`+30s` backoff up to 10 retries) and calls `media_publish` once `FINISHED`, then calls `cleanupStorageIfUnused()`.
  6. Daily at `03:30 UTC`, `social-hub-storage-cleanup` invokes `POST /api/workers/storage/cleanup` to delete >7-day completed task media and >2-hour unreferenced orphan uploads.

---

## 3. Gemini AI Content Engine Architecture

Located in [gemini-client.ts](../src/lib/ai/gemini-client.ts) and [user-api-key.ts](../src/lib/ai/user-api-key.ts):
- **BYOK Resolution:** `resolveUserGeminiApiKey(userId)` queries `profiles.gemini_api_key_encrypted` via `createAdminClient()`, decrypts via AES-256-GCM, and falls back to `process.env.GEMINI_API_KEY` **only** if the user has not stored a personal key (if decryption of a stored key fails, it throws an actionable error rather than silently billing the shared key).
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
| `/` | Public | Product landing page ([page.tsx](../src/app/page.tsx)) |
| `/login` | Public (redirects authenticated users to `/dashboard`) | Email/password & Google Sign-In / Sign-Up ([login/page.tsx](../src/app/login/page.tsx)) |
| `/auth/callback` | Public OAuth Exchange | Supabase session code exchange + safe internal redirect |
| `/privacy`, `/terms`, `/data-deletion` | Public | Compliance pages for Google/Meta app review |
| `/dashboard` | Protected | Workspace metrics, connected channel summary, recent publish tasks |
| `/upload` | Protected | Single Studio & Batch Queue (up to 15 videos) |
| `/calendar` | Protected | Monthly schedule grid with live reschedule/cancel sync |
| `/channels` | Protected | Connect/pause/disconnect YouTube, Facebook Pages & Instagram |
| `/analytics` | Protected | Cross-platform engagement KPIs, timelines & content leaderboard |
| `/history` | Protected | Task log (`published`, `scheduled`, `processing`, `failed`, `cancelled`) + retry |
| `/settings` | Protected | Display name, password change/reset email, BYOK Gemini API key |

### API Routes (`src/app/api/**/route.ts`)
| Route | Method | Auth / Rate Limit | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/auth/youtube/connect` & `callback` | `GET` | Session user + HMAC state + `OAUTH_*` | YouTube OAuth 2.0 connection |
| `/api/auth/facebook/connect` & `callback` | `GET` | Session user + HMAC state + `OAUTH_*` | Dedicated Facebook Pages OAuth |
| `/api/auth/instagram/connect` & `callback` | `GET` | Session user + HMAC state + `OAUTH_*` | Dedicated Instagram Professional OAuth (8-tier discovery) |
| `/api/auth/meta/connect` & `callback` | `GET` | Session user + HMAC state + `OAUTH_*` | Combined Meta Pages + Instagram OAuth |
| `/api/youtube/upload/initiate` | `POST` | Session user + `UPLOAD_INIT` | Creates Google resumable upload URI |
| `/api/youtube/upload/verify` | `POST` | Session user + `UPLOAD_PROXY` | Verifies completion on allowlisted Google URL & updates task |
| `/api/youtube/thumbnail/set` | `POST` | Session user + `UPLOAD_PROXY` | Uploads `<= 2 MB` custom thumbnail to YouTube |
| `/api/meta/facebook/upload/initiate` | `POST` | Session user + `UPLOAD_INIT` | Starts Facebook resumable upload session |
| `/api/meta/facebook/upload/transfer` | `POST` | Session user + `UPLOAD_PROXY` | Proxies `<= 10 MB` video chunks to Graph API |
| `/api/meta/facebook/upload/finish` | `POST` | Session user + `UPLOAD_INIT` | Finalizes & optionally schedules Facebook video |
| `/api/meta/instagram/upload/initiate` | `POST` | Session user + `UPLOAD_INIT` | Creates immediate `REELS` resumable container |
| `/api/meta/instagram/upload/status` | `POST` | Session user + `UPLOAD_PROXY` | Polls Graph API container encoding status |
| `/api/meta/instagram/upload/publish` | `POST` | Session user + `UPLOAD_INIT` | Calls `media_publish` and marks task `published` |
| `/api/meta/instagram/schedule` | `POST` | Session user + `DRAFT_MUTATION` | Validates storage path or DNS-checked HTTPS URL & queues Reel |
| `/api/storage/scheduled-upload/sign` | `POST` | Session user + `STORAGE_SIGN` | Mints signed upload URL (`<= 25` queued storage files/user) |
| `/api/storage/validate-url` | `POST` | Session user + `URL_VALIDATE` | SSRF-hardened DNS-pinned probe of Drive/Dropbox/direct MP4 URLs |
| `/api/workers/instagram/initiate` | `POST` | Timing-safe `CRON_SECRET` | Job A: claims due tasks & initiates Instagram `video_url` containers |
| `/api/workers/instagram/publish` | `POST` | Timing-safe `CRON_SECRET` | Job B: polls encoding & runs `media_publish` + cleans storage |
| `/api/workers/storage/cleanup` | `POST` | Timing-safe `CRON_SECRET` | Fail-closed purge of expired task files & >2h orphaned objects |

### Server Actions (`src/app/actions/*.ts`)
- [auth.ts](../src/app/actions/auth.ts): `getCurrentUser` (`React.cache`), `signIn`, `signUp`, `signInWithGoogle`, `signOut`.
- [channels.ts](../src/app/actions/channels.ts): `getConnectedChannels`, `disconnectChannel`, `toggleChannelActive`.
- [drafts.ts](../src/app/actions/drafts.ts): `saveVideoDraft`, `getVideoDrafts`, `deleteVideoDraft`.
- [batch.ts](../src/app/actions/batch.ts): `saveBatchVideoDrafts`, `cancelBatchDraftsAction` (max 15 items/request).
- [tasks.ts](../src/app/actions/tasks.ts): `createPublishTasks`, `updatePublishTask`, `getPublishHistory` (with stale task cleanup), `getPublishStats`, `retryScheduledTaskAction`.
- [calendar.ts](../src/app/actions/calendar.ts): `getScheduledDrops`, `rescheduleDropAction`, `cancelScheduledDropAction`, `clearUnqueuedTargetDraftsAction`.
- [analytics.ts](../src/app/actions/analytics.ts): `getCrossPlatformAnalyticsAction` (up to 100 recent published tasks, batched platform lookups).
- [ai.ts](../src/app/actions/ai.ts): `generateVideoMetadataAction`, `regenerateTitlesAction`, `regenerateTagsAction`, `generateBatchMetadataAction`.
- [settings.ts](../src/app/actions/settings.ts): `getUserSettingsData`, `updateDisplayNameAction`, `updatePasswordAction`, `sendPasswordResetEmailAction`, `saveAndVerifyGeminiKeyAction`, `removeGeminiKeyAction`.
